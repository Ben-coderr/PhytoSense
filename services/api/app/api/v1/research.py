from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from ...services.research_service import ResearchUnavailable, conduct_deep_research

router = APIRouter(tags=["research"])


class ResearchRequest(BaseModel):
    scientific_name: str = Field(..., min_length=2, max_length=200)


@router.post("/research")
async def research_plant(req: ResearchRequest):
    try:
        res = await conduct_deep_research(req.scientific_name)
    except ResearchUnavailable as err:
        # 503, not 500: the feature is correctly implemented but unconfigured.
        # The client shows this message instead of a fabricated dossier.
        raise HTTPException(
            status_code=503,
            detail={
                "error": "research_unavailable",
                "message": str(err),
                # False when a provider is configured and merely failed, so
                # the client does not tell the user to add a key they have.
                "requires_api_key": getattr(err, "requires_api_key", True),
            },
        ) from err
    except Exception as err:
        raise HTTPException(status_code=502, detail=f"Deep research failed: {err}") from err

    data = res["data"]
    return {
        "scientific_name": data.scientific_name,
        "region": data.region,
        "researched_compounds": data.researched_compounds,
        "similar_local_plants": [
            {
                "name": s.name,
                "shared_compounds": s.shared_compounds,
                "match_reason": s.match_reason,
            }
            for s in data.similar_local_plants
        ],
        "predicted_activities": data.predicted_activities,
        "meta": res["meta"],
    }
