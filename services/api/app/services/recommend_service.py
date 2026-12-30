"""
Deterministic, explainable plant recommendation.

Every number returned here is derived from the curated catalogue and the need
ontology; nothing is modelled or guessed. Safety exclusions are applied before
scoring, so a contraindicated plant can never surface however well it scores.
"""

from pathlib import Path
from typing import Any, Dict, List, Optional

import yaml

from ..db import repository as repo

ONTOLOGY_PATH = Path(__file__).resolve().parents[2] / "config" / "need_ontology.yaml"

# Grades come from the source study's design. Until the pipeline derives them
# per-record, every row carries 'C', so this weighting is deliberately flat
# enough that it cannot masquerade as clinical evidence grading.
EVIDENCE_WEIGHTS = {"A": 1.0, "B": 0.75, "C": 0.50, "D": 0.25}

_ontology_cache: Optional[dict] = None


def load_ontology() -> dict:
    global _ontology_cache
    if _ontology_cache is None:
        if ONTOLOGY_PATH.exists():
            with open(ONTOLOGY_PATH, "r", encoding="utf-8") as f:
                _ontology_cache = (yaml.safe_load(f) or {}).get("needs", {})
        else:
            _ontology_cache = {}
    return _ontology_cache


def _target_weights(needs: List[str]) -> tuple[Dict[str, float], Optional[str], List[str]]:
    """Merge the activity weights of every selected need, normalised to sum 1."""
    ontology = load_ontology()
    weights: Dict[str, float] = {}
    route: Optional[str] = None
    unknown: List[str] = []

    for key in needs:
        definition = ontology.get(key)
        if not definition:
            unknown.append(key)
            continue
        if route is None:
            route = definition.get("route_preference", "any")
        for code, weight in (definition.get("activities") or {}).items():
            weights[code] = weights.get(code, 0.0) + weight

    total = sum(weights.values())
    if total > 0:
        weights = {k: v / total for k, v in weights.items()}
    return weights, route, unknown


def recommend_plants_for_need(
    needs: List[str],
    profile: Optional[Dict[str, Any]] = None,
    route: Optional[str] = None,
    limit: int = 5,
    lang: str = "fr",
) -> Dict[str, Any]:
    profile = profile or {}
    target_weights, ontology_route, unknown_needs = _target_weights(needs)
    preferred_route = route or ontology_route

    if not target_weights:
        return {
            "results": [],
            "excluded_for_safety": 0,
            "total_matches": 0,
            "unknown_needs": unknown_needs,
            "message": (
                "No known need was selected. Call GET /v1/recommend/needs for valid keys."
                if unknown_needs
                else "No need selected."
            ),
        }

    is_pregnant = bool(profile.get("pregnant"))
    is_child = bool(profile.get("child"))
    allergies = [a.lower() for a in (profile.get("allergy_families") or [])]

    scored: List[Dict[str, Any]] = []
    excluded = 0

    for plant in repo.all_plants_with_context():
        banners = []
        exclude = False

        for flag in plant["safety_flags"]:
            applies = flag.get("route")
            if (
                applies
                and applies != "any"
                and preferred_route
                and preferred_route != "any"
                and applies != preferred_route
            ):
                continue

            name = flag["flag"]
            if (
                (name == "pregnancy_avoid" and is_pregnant)
                or (name == "child_avoid" and is_child)
                or (name == "allergen_asteraceae" and "asteraceae" in allergies)
            ):
                exclude = True
                break
            banners.append(flag)

        if exclude:
            excluded += 1
            continue

        plant_activities = {a["code"]: a for a in plant["activities"]}
        matched = [code for code in target_weights if code in plant_activities]
        if not matched:
            continue

        s_activity = sum(target_weights[code] for code in matched)
        grades = [plant_activities[c].get("evidence_grade") or "C" for c in matched]
        best_grade = min(grades)
        s_evidence = EVIDENCE_WEIGHTS.get(best_grade, 0.5)
        s_route = 1.0 if (not preferred_route or preferred_route == "any") else 0.8

        # 0.50 activity match + 0.25 evidence + 0.15 local availability + 0.10 route.
        # Every catalogue plant is Algerian, so the availability term is constant
        # at 1.0 and shifts all scores equally rather than discriminating.
        final_score = 0.50 * s_activity + 0.25 * s_evidence + 0.15 * 1.0 + 0.10 * s_route

        scored.append(
            {
                "plant_id": plant["id"],
                "accepted_name": plant["scientific_name"],
                "names": {
                    "la": plant["scientific_name"],
                    "fr": plant["french_name"] or "",
                    "ar": plant["arabic_name"] or "",
                },
                "family": plant["family"],
                "score": round(final_score, 3),
                "score_breakdown": {
                    "activity_match": round(s_activity, 2),
                    "evidence": round(s_evidence, 2),
                    "local_availability": 1.0,
                    "route_suitability": s_route,
                },
                "evidence_grade": best_grade,
                "source_study": plant["source_study"],
                "matched_activities": matched,
                "part_used": plant["part_used"],
                "composition_raw": plant["composition"],
                "compounds": plant["compounds"],
                "safety_banners": banners,
                "region": plant["region"],
            }
        )

    scored.sort(key=lambda p: -p["score"])

    return {
        "results": scored[:limit],
        "excluded_for_safety": excluded,
        "total_matches": len(scored),
        "unknown_needs": unknown_needs,
        "message": None,
    }
