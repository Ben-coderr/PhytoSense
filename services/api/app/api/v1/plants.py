from fastapi import APIRouter, HTTPException, Query

from ...domain import disclaimers
from ...db import repository as repo
from ...services.prediction_service import predict_plant_properties

router = APIRouter(prefix="/plants", tags=["plants"])


@router.get("")
@router.get("/")
def list_plants(
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
):
    total, items = repo.list_plants(limit=limit, offset=offset)
    return {"total": total, "limit": limit, "offset": offset, "items": items}


@router.get("/search")
def search_plants(
    q: str = Query(..., min_length=2, description="Plant name in Latin, French or Arabic"),
    limit: int = Query(25, ge=1, le=100),
    in_text: bool = Query(False, description="Also search composition and activity text"),
):
    """
    Name search over the curated catalogue.

    `found_local: false` is a real answer: the catalogue holds 155 Algerian
    species and most of the world's flora is legitimately absent. Callers must
    render that as "not in the catalogue" rather than substituting a guess.
    """
    results = repo.search_plants(q, limit=limit, in_text=in_text)
    exact = [r for r in results if r["match_type"] != "partial"]

    return {
        "query": q,
        "found_local": bool(exact),
        "results": results,
        "count": len(results),
        # True when nothing matched the whole query and the list below only
        # shares some words with it.
        "partial_only": bool(results) and not exact,
        "message": None if exact else "No catalogue entry matches this name.",
    }


@router.get("/{plant_id}")
def get_plant_by_id(plant_id: int, lang: str = "fr"):
    plant = repo.get_plant(plant_id)
    if not plant:
        raise HTTPException(status_code=404, detail="Plant not found")
    # The monograph is a therapeutic surface: it lists activities and safety
    # flags, so it carries the same disclaimer as the recommender.
    return {**plant, "disclaimer": disclaimers.therapeutic(lang)}


@router.get("/{plant_id}/predict")
async def predict_plant(plant_id: int, lang: str = "fr"):
    """
    Predict therapeutic activities from the plant's recorded chemistry.

    Returns `sufficient_data: false` when the catalogue has no compounds for the
    plant, instead of producing generic prose that reads like a real finding.
    """
    plant = repo.get_plant(plant_id)
    if not plant:
        raise HTTPException(status_code=404, detail="Plant not found")

    result = await predict_plant_properties(
        compounds=plant["compounds"],
        composition_text=plant["composition"],
        scientific_name=plant["scientific_name"],
        known_activities=[a["code"] for a in plant["activities"]],
    )
    prediction = result["prediction"]
    return {
        "plant_id": plant_id,
        "scientific_name": plant["scientific_name"],
        "sufficient_data": prediction.sufficient_data,
        "predicted_activities": prediction.predicted_activities,
        "reasoning": prediction.reasoning,
        "disclaimer": disclaimers.prediction(lang),
        "based_on_compounds": prediction.based_on_compounds,
        "meta": result["meta"],
    }
