import base64
import binascii
from typing import Optional

from fastapi import APIRouter, HTTPException, Request

from ...db import repository as repo
from ...providers.base import AllProvidersFailed
from ...providers.registry import plant_id_router

router = APIRouter(tags=["identify"])

MAX_IMAGE_BYTES = 12 * 1024 * 1024


async def _extract_image(request: Request) -> tuple[bytes, Optional[str]]:
    content_type = request.headers.get("content-type", "")

    if "application/json" in content_type:
        try:
            body = await request.json()
        except Exception as e:
            raise HTTPException(status_code=400, detail=f"Invalid JSON body: {e}") from e

        b64_str = body.get("image_base64") or body.get("image") or ""
        if "," in b64_str:  # strip a data: URI prefix
            b64_str = b64_str.split(",", 1)[1]
        if not b64_str:
            raise HTTPException(status_code=400, detail="Missing 'image_base64' in request payload")
        try:
            return base64.b64decode(b64_str, validate=True), body.get("organ")
        except (binascii.Error, ValueError) as e:
            raise HTTPException(status_code=400, detail=f"Invalid base64 image data: {e}") from e

    try:
        form = await request.form()
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Failed to parse form data: {e}") from e

    image_file = form.get("image")
    if not image_file or not hasattr(image_file, "read"):
        raise HTTPException(status_code=400, detail="Missing 'image' file in multipart form data")
    organ = form.get("organ")
    return await image_file.read(), (organ if isinstance(organ, str) else None)


@router.post("/identify")
async def identify_plant(request: Request):
    """
    Identify a plant from a photo via the vision provider chain, then look the
    species up in the curated catalogue.

    Three distinct outcomes, none of which may be confused for another:
      - identified and present in the catalogue
      - identified but absent from the catalogue (`found_local: false`)
      - not identified at all (404) or no provider configured (503)
    """
    contents, organ = await _extract_image(request)

    if not contents:
        raise HTTPException(status_code=400, detail="Uploaded image is empty")
    if len(contents) > MAX_IMAGE_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"Image exceeds {MAX_IMAGE_BYTES // (1024 * 1024)} MB limit",
        )

    try:
        router_res = await plant_id_router.run({"image_bytes": contents, "organ": organ})
    except AllProvidersFailed as err:
        detail = str(err)
        # No slots at all means nothing is configured, as opposed to a
        # configured provider that failed on this particular image.
        unconfigured = not plant_id_router.slots or "not configured" in detail
        raise HTTPException(
            status_code=503,
            detail={
                "error": "identification_unavailable",
                "message": (
                    "Photo identification needs a vision provider. Set PLANTNET_API_KEY "
                    "or KINDWISE_API_KEY."
                    if unconfigured
                    else "Every vision provider failed for this image."
                ),
                "requires_api_key": unconfigured,
                "providers": detail,
            },
        ) from err

    scientific_names: list[str] = router_res.value or []
    meta = {
        "provider": router_res.provider,
        "degraded": router_res.degraded,
        "latency_ms": router_res.latency_ms,
    }

    if not scientific_names:
        raise HTTPException(status_code=404, detail="No plant could be identified in this image")

    matches = repo.match_scientific_names(scientific_names)

    if not matches:
        return {
            "found_local": False,
            "scientific_name": scientific_names[0],
            "candidates": scientific_names[:5],
            "message": (
                f"'{scientific_names[0]}' was identified but is not in the curated "
                "Algerian catalogue of 155 species."
            ),
            "meta": meta,
        }

    return {
        "found_local": True,
        "scientific_name": matches[0]["scientific_name"],
        "candidates": scientific_names[:5],
        "results": matches,
        "meta": meta,
    }
