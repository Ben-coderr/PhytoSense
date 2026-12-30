"""
Deterministic, zero-network fallback for the LLM capability.

This provider exists so the app keeps working without an AI key. What it must
not do is *sound* like it is working. The previous version answered every
request with confident phytochemistry — asked about "Plastic chair" it returned
compounds, similar plants and therapeutic activities — which is worse than an
outage, because nothing on screen marked it as filler.

Two rules:

1. Predict only from compounds actually recorded for the plant, and say which
   ones were used. No recorded chemistry means `sufficient_data=False`.
2. Literature research has no deterministic answer, so it is declined outright
   rather than approximated.
"""

from typing import Any

from ..base import CapabilityNotSupported, Provider
from ...domain.schemas import AIPredictionResponse

# Chemical class -> plausible activity, with the pharmacological basis.
#
# These are textbook class-level associations, not findings about any specific
# plant, and the wording below must keep saying so.
COMPOUND_CLASS_RULES: list[tuple[tuple[str, ...], str, str]] = [
    (
        ("flavonoïde", "flavonoide", "polyphenol", "polyphénol", "tanin"),
        "antioxydant",
        "les flavonoïdes, polyphénols et tanins sont des capteurs de radicaux libres documentés",
    ),
    (
        ("terpène", "terpene", "monoterpène", "sesquiterpène", "huile essentielle"),
        "antibactérien",
        "les monoterpènes et huiles essentielles désorganisent les membranes bactériennes",
    ),
    (
        ("huile essentielle", "terpène", "terpene"),
        "antifongique",
        "les huiles essentielles riches en terpènes inhibent la croissance fongique",
    ),
    (
        ("tanin",),
        "cicatrisant",
        "les tanins précipitent les protéines et favorisent la réparation tissulaire",
    ),
    (
        ("alcaloïde", "alcaloide"),
        "analgésique",
        "plusieurs alcaloïdes végétaux agissent sur les récepteurs nociceptifs",
    ),
    (
        ("saponine",),
        "anti-inflammatoire",
        "les saponines triterpéniques modulent la cascade inflammatoire",
    ),
    (
        ("coumarine",),
        "antispasmodique",
        "les coumarines exercent un effet relaxant sur les fibres musculaires lisses",
    ),
]


class RuleBasedLLMProvider(Provider):
    """Deterministic fallback. Declines anything it cannot derive."""

    name = "rule_based"
    priority = 99
    timeout_s = 1.0

    async def call(self, request: Any) -> Any:
        task = request.get("task")

        if task == "predict":
            return self._predict(request)

        # No offline source of literature compounds or cross-species synthesis
        # exists. Declining keeps the caller's "needs an AI provider" message
        # truthful instead of handing back invented chemistry.
        raise CapabilityNotSupported(
            f"the deterministic rulebase cannot perform '{task}'; configure an AI provider"
        )

    def _predict(self, request: dict) -> AIPredictionResponse:
        compounds: list[str] = [c for c in (request.get("compounds") or []) if c]
        scientific_name = request.get("scientific_name") or "cette plante"

        if not compounds:
            return AIPredictionResponse(
                sufficient_data=False,
                predicted_activities=[],
                based_on_compounds=[],
                reasoning=(
                    f"Aucun composé chimique n'est enregistré pour {scientific_name} "
                    "dans le catalogue. Aucune prédiction ne peut être formulée à "
                    "partir des données disponibles."
                ),
            )

        normalized = [c.lower() for c in compounds]
        activities: list[str] = []
        justifications: list[str] = []
        used: list[str] = []

        for keywords, activity, basis in COMPOUND_CLASS_RULES:
            matched = [
                compounds[i]
                for i, comp in enumerate(normalized)
                if any(k in comp for k in keywords)
            ]
            if matched and activity not in activities:
                activities.append(activity)
                justifications.append(f"{activity} — {basis} ({', '.join(sorted(set(matched)))})")
                used.extend(matched)

        if not activities:
            return AIPredictionResponse(
                sufficient_data=False,
                predicted_activities=[],
                based_on_compounds=compounds,
                reasoning=(
                    f"Les composés enregistrés pour {scientific_name} "
                    f"({', '.join(compounds)}) ne correspondent à aucune classe "
                    "chimique du référentiel déterministe. Aucune prédiction n'est émise."
                ),
            )

        return AIPredictionResponse(
            sufficient_data=True,
            predicted_activities=activities,
            based_on_compounds=sorted(set(used)),
            reasoning=(
                "Hypothèses déduites hors ligne des classes chimiques enregistrées, "
                "sans modèle d'IA. Il s'agit d'associations connues au niveau de la "
                f"classe chimique, et non de résultats mesurés sur {scientific_name} : "
                + " ; ".join(justifications)
                + "."
            ),
        )
