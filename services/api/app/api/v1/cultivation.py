"""
Cultivation endpoints: suitability, planting calendar and irrigation.

Every figure here is computed from real weather. When weather cannot be
retrieved the endpoints return 503 and say so, rather than answering from
synthesised data -- which is what the provider used to do, inventing a week of
temperatures from the latitude and labelling it a climate normal.
"""

from typing import Optional

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from ...providers.agro.open_meteo import WeatherUnavailable
from ...services.cultivation_service import cultivation_service

router = APIRouter(prefix="/cultivation", tags=["cultivation"])

WEATHER_UNAVAILABLE_DETAIL = {
    "error": "weather_unavailable",
    "message": (
        "Live weather could not be retrieved, so no agronomic estimate can be "
        "produced for this location right now. Please try again shortly."
    ),
}


class SuitabilityRequest(BaseModel):
    lat: float = Field(..., ge=-90, le=90, description="Latitude")
    lon: float = Field(..., ge=-180, le=180, description="Longitude")
    plant_id: Optional[int] = None
    scientific_name: Optional[str] = None
    # No default: a pH is scored only when it has actually been measured.
    # This used to default to 7.2 and come back as a measured value.
    soil_ph: Optional[float] = Field(
        None, ge=3.5, le=11.0, description="Measured soil pH, if known"
    )


@router.post("/suitability")
async def get_suitability(req: SuitabilityRequest):
    try:
        return await cultivation_service.evaluate_suitability(
            lat=req.lat,
            lon=req.lon,
            plant_id=req.plant_id,
            scientific_name=req.scientific_name,
            soil_ph=req.soil_ph,
        )
    except WeatherUnavailable:
        raise HTTPException(status_code=503, detail=WEATHER_UNAVAILABLE_DETAIL)
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=500, detail=f"Failed to calculate suitability: {e}"
        )


@router.get("/calendar")
async def get_calendar(
    lat: float = Query(..., ge=-90, le=90),
    lon: float = Query(..., ge=-180, le=180),
    plant_id: Optional[int] = Query(None),
    scientific_name: Optional[str] = Query(None),
):
    try:
        return await cultivation_service.get_planting_calendar(
            lat=lat, lon=lon, plant_id=plant_id, scientific_name=scientific_name
        )
    except WeatherUnavailable:
        raise HTTPException(status_code=503, detail=WEATHER_UNAVAILABLE_DETAIL)
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to calculate calendar: {e}")


@router.get("/irrigation")
async def get_irrigation(
    lat: float = Query(..., ge=-90, le=90),
    lon: float = Query(..., ge=-180, le=180),
    plant_id: Optional[int] = Query(None),
    scientific_name: Optional[str] = Query(None),
):
    try:
        return await cultivation_service.get_irrigation_plan(
            lat=lat, lon=lon, plant_id=plant_id, scientific_name=scientific_name
        )
    except WeatherUnavailable:
        raise HTTPException(status_code=503, detail=WEATHER_UNAVAILABLE_DETAIL)
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=500, detail=f"Failed to generate irrigation plan: {e}"
        )


@router.get("/crops")
def list_crops():
    """The crop profiles with stored ECOCROP parameters. Needs no weather."""
    crops = cultivation_service.crop_params.get("crops", {})
    return [
        {
            "key": k,
            "names": v.get("names", [k]),
            "kc_mid": v.get("kc_mid"),
            "sowing_months": v.get("sowing_months"),
            "harvest_months": v.get("harvest_months"),
        }
        for k, v in crops.items()
    ]
