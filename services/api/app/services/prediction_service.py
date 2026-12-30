from typing import Optional

from ..domain.schemas import AIPredictionResponse
from ..providers.base import AllProvidersFailed
from ..providers.registry import llm_router


async def predict_plant_properties(
    compounds: list[str],
    composition_text: Optional[str] = None,
    scientific_name: Optional[str] = None,
    known_activities: Optional[list[str]] = None,
) -> dict:
    """
    Predict therapeutic activities from a plant's recorded chemistry.

    Prefers a configured AI provider and falls back to the deterministic
    rulebase. If every provider fails, that is reported as insufficient data
    rather than dressed up as a result.
    """
    request = {
        "task": "predict",
        "compounds": compounds,
        "composition_text": composition_text or "",
        "scientific_name": scientific_name or "",
        "known_activities": known_activities or [],
    }

    try:
        result = await llm_router.run(request)
    except AllProvidersFailed as err:
        return {
            "prediction": AIPredictionResponse(
                sufficient_data=False,
                predicted_activities=[],
                based_on_compounds=[],
                reasoning=(
                    "Aucun moteur de prédiction n'est disponible actuellement. "
                    "Aucune hypothèse n'est générée."
                ),
            ),
            "meta": {
                "provider": None,
                "degraded": True,
                "available": False,
                "attempts": 0,
                "latency_ms": None,
                "detail": str(err),
            },
        }

    return {
        "prediction": result.value,
        "meta": {
            "provider": result.provider,
            # The UI uses this to label an answer that came from the offline
            # rulebase rather than a model.
            "deterministic": result.provider == "rule_based",
            "degraded": result.degraded,
            "available": True,
            "attempts": result.attempts,
            "latency_ms": result.latency_ms,
        },
    }
