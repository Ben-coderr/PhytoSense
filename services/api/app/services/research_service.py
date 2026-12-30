"""
Deep research: given a species absent from the catalogue, ask an AI provider for
its known compounds, then cross-reference those against the curated Algerian
catalogue to surface chemically similar local plants.

The cross-reference step is real and deterministic. The compound-extraction step
is not — it needs a model. Without one, this service raises; it never falls back
to generic phytochemistry, which previously let "Plastic chair" return a full
research dossier.
"""

import json
import logging
from typing import Any, Dict

from ..db import repository as repo
from ..domain.schemas import ResearchResponse, SimilarPlant
from ..providers.base import AllProvidersFailed
from ..providers.registry import llm_router

logger = logging.getLogger("phytosense.research")


def _unavailable_reason(err: "AllProvidersFailed") -> tuple[str, bool]:
    """
    Why research could not run, and whether a key is what is missing.

    Saying "needs an API key" when a key is configured and the model was merely
    busy sends the user hunting for a configuration problem that is not there.
    """
    configured = [name for name, _ in (getattr(err, "errors", None) or [])]
    detail = "; ".join(f"{name}: {msg[:120]}" for name, msg in (getattr(err, "errors", None) or []))

    if not configured:
        return (
            "Deep research needs an AI provider (GEMINI_API_KEY, GROQ_API_KEY, "
            "OPENROUTER_API_KEY or MISTRAL_API_KEY). No offline substitute "
            "exists for literature compound extraction.",
            True,
        )
    return (
        "An AI provider is configured but none could answer right now. "
        f"Tried {len(configured)}: {detail}. "
        "Free tiers return 'high demand' under load -- try again shortly.",
        False,
    )


class ResearchUnavailable(RuntimeError):
    """
    No AI provider could supply the literature step.

    `requires_api_key` separates "nothing is configured" from "something is
    configured but could not answer", because telling someone to add a key they
    already have sends them after a problem that is not there.
    """

    requires_api_key: bool = True


def _find_similar_local_plants(compounds: list[str], limit: int = 5) -> list[dict[str, Any]]:
    """Rank catalogue plants by how many of `compounds` they share."""
    compounds_lower = [c.lower() for c in compounds if c]
    if not compounds_lower:
        return []

    scored = []
    for plant in repo.all_plants_with_context():
        haystack = " ".join(
            filter(None, [plant.get("composition"), ", ".join(plant.get("compounds") or [])])
        ).lower()
        shared = [c for c in compounds_lower if c in haystack]
        if shared:
            scored.append(
                {
                    "scientific_name": plant["scientific_name"],
                    "composition": plant["composition"],
                    "biological_activity": plant["biological_activity"],
                    "shared": sorted(set(shared)),
                    "score": len(set(shared)),
                }
            )

    scored.sort(key=lambda p: -p["score"])
    return scored[:limit]


async def conduct_deep_research(scientific_name: str) -> Dict[str, Any]:
    try:
        step1 = await llm_router.run(
            {"task": "research_compounds", "scientific_name": scientific_name}
        )
    except AllProvidersFailed as err:
        message, needs_key = _unavailable_reason(err)
        unavailable = ResearchUnavailable(message)
        unavailable.requires_api_key = needs_key
        raise unavailable from err

    compounds: list[str] = step1.value or []
    top_matches = _find_similar_local_plants(compounds)

    prompt = (
        f"You are an expert pharmacognosist analysing: {scientific_name}.\n"
        f"Its reported active compounds are: {', '.join(compounds) or 'unknown'}.\n\n"
        "Chemically similar plants from the curated Algerian catalogue:\n"
        f"{json.dumps(top_matches, indent=2, ensure_ascii=False)}\n\n"
        "Predict the therapeutic properties and explain each similarity match. "
        "If the name given is not a plant, say so plainly and return empty lists."
    )

    try:
        step3 = await llm_router.run(
            {"task": "research_synthesis", "prompt": prompt, "scientific_name": scientific_name}
        )
    except AllProvidersFailed as err:
        message, needs_key = _unavailable_reason(err)
        unavailable = ResearchUnavailable(
            f"The compounds were retrieved, but synthesis could not run. {message}"
        )
        unavailable.requires_api_key = needs_key
        raise unavailable from err

    result: ResearchResponse = step3.value
    result.scientific_name = scientific_name
    result.researched_compounds = compounds

    # Replace whatever the model asserted about local plants with the real
    # cross-reference, so this list always reflects the catalogue.
    result.similar_local_plants = [
        SimilarPlant(
            name=m["scientific_name"],
            shared_compounds=m["shared"],
            match_reason=(
                f"Partage {m['score']} classe(s) de composés avec {scientific_name} "
                f"d'après la composition enregistrée au catalogue."
            ),
        )
        for m in top_matches
    ]

    return {
        "data": result,
        "meta": {
            "provider": step3.provider,
            "degraded": step3.degraded,
            "latency_ms": step3.latency_ms,
        },
    }
