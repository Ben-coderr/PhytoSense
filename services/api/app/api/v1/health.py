from fastapi import APIRouter

from ...db import repository as repo
from ...providers.registry import llm_router, plant_id_router

router = APIRouter(tags=["health"])


@router.get("/health")
def health_check():
    return {"status": "ok", "version": "2.0.0"}


def _serialize_slots(router_inst):
    return [
        {
            "name": slot.provider.name,
            "priority": slot.provider.priority,
            "state": slot.breaker.state,
            "consecutive_fails": slot.breaker.consecutive_fails,
            "quota_used_today": slot.quota.day_count,
            "quota_limit_day": slot.quota.per_day,
            "success_rate_ewma": round(slot.ewma_ok, 3),
            "latency_p50_ms": round(slot.ewma_ms, 1),
        }
        for slot in router_inst.slots
    ]


@router.get("/health/providers")
def get_providers_health():
    """Live circuit-breaker state, quota usage and health scores per provider."""
    return {
        "plant_id": _serialize_slots(plant_id_router),
        "llm": _serialize_slots(llm_router),
    }


@router.get("/capabilities")
def get_capabilities():
    """
    What this deployment can actually do right now.

    Clients call this on load so a feature that needs an unset API key is
    presented as unavailable up front, instead of looking functional until the
    user clicks it and gets an error (or, previously, invented output).
    """
    vision_providers = [s.provider.name for s in plant_id_router.slots]
    ai_providers = [s.provider.name for s in llm_router.slots if s.provider.name != "rule_based"]

    try:
        catalogue_size = repo.count_plants()
        catalogue_stats = repo.catalogue_stats()
        catalogue_ok = True
    except repo.CatalogueUnavailable:
        catalogue_size, catalogue_ok = 0, False
        catalogue_stats = {}

    return {
        "catalogue": {
            "available": catalogue_ok,
            "plant_count": catalogue_size,
            "activity_links": catalogue_stats.get("activity_links", 0),
            "safety_flags": catalogue_stats.get("safety_flags", 0),
            "plants_without_activity": catalogue_stats.get("plants_without_activity", 0),
            "activity_distribution": catalogue_stats.get("activity_distribution", []),
            "evidence_basis": catalogue_stats.get("evidence_basis", {}),
            "family_distribution": catalogue_stats.get("family_distribution", []),
            "features": ["search", "recommend", "diagnose", "monograph"],
        },
        "photo_identification": {
            "available": bool(vision_providers),
            "providers": vision_providers,
            "requires": ["PLANTNET_API_KEY", "KINDWISE_API_KEY"],
            "note": None if vision_providers else "No vision provider configured.",
        },
        "ai_prediction": {
            # The deterministic rulebase always answers, but only from recorded
            # chemistry, so flag whether a model is backing it.
            "available": True,
            "deterministic_fallback": True,
            "providers": ai_providers,
            "note": None if ai_providers else "Running on the offline rulebase; no AI model configured.",
        },
        "deep_research": {
            # Has no offline equivalent: without a model it is simply off.
            "available": bool(ai_providers),
            "providers": ai_providers,
            "requires": ["GEMINI_API_KEY", "GROQ_API_KEY", "OPENROUTER_API_KEY", "MISTRAL_API_KEY"],
            "note": None if ai_providers else "Requires an AI provider; no offline substitute exists.",
        },
        "agronomy": {
            "available": True,
            "providers": ["open-meteo"],
            # There is no offline substitute: the synthesised climate-normal
            # fallback was removed because its output was indistinguishable
            # from measured weather.
            "note": "Live Open-Meteo forecast and measured trailing-year rainfall. Reports unavailable when the service cannot be reached.",
        },
    }
