"""The cluster's default background.

The background a cluster's operator set for every workspace on the cluster.
A desktop draws it where neither the person nor the workspace chose one, and
its built-in image where the cluster has none either. brand.json, at the
kernel's /branding/, names it by the SHA-256 of its bytes; the image itself
is the object background/<sha256> in the cluster's branding storage, which
this route reads with the desktop's read-only key and passes on.

    GET /cluster-background?v=<sha256>   the image, for anybody signed in

The address names the image by its content, so a browser keeps it for good.
"""

from __future__ import annotations

import logging
import re

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response, StreamingResponse

from app.core.auth import get_signed_in_user
from app.core.config import Settings, get_settings
from app.services import branding_storage

logger = logging.getLogger(__name__)

router = APIRouter(tags=["cluster-background"])

_VERSION = re.compile(r"[0-9a-f]{64}")
# What a background is served as. Anything else the storage holds is not
# passed on, whatever it is: never an SVG, which a browser would run.
_SERVED_TYPES = frozenset({"image/jpeg", "image/png", "image/webp"})
_IMMUTABLE = "private, max-age=31536000, immutable"
_NONE = "The cluster has no default background"


def _not_found() -> HTTPException:
    return HTTPException(status_code=404, detail=_NONE)


@router.get("/cluster-background")
async def get_cluster_background(
    request: Request,
    v: str = "",
    user: dict = Depends(get_signed_in_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """Asks nothing of what the person holds: it is the same for anybody
    signed in."""
    if not _VERSION.fullmatch(v):
        raise HTTPException(status_code=422, detail="v must be a SHA-256 in lower-case hex")
    storage = branding_storage.branding_storage(settings)
    if storage is None:
        raise _not_found()

    etag = f'"{v}"'
    headers = {"Cache-Control": _IMMUTABLE, "ETag": etag, "X-Content-Type-Options": "nosniff"}
    held = [
        tag.strip().removeprefix("W/")
        for tag in request.headers.get("if-none-match", "").split(",")
    ]
    if etag in held:
        return Response(status_code=304, headers=headers)

    key = f"background/{v}"
    client = branding_storage.new_client()
    try:
        upstream = await client.send(
            client.build_request(
                "GET", storage.object_url(key), headers=storage.signed_get_headers(key)
            ),
            stream=True,
        )
    except httpx.HTTPError as exc:
        await client.aclose()
        logger.warning("the branding storage could not be reached: %s", type(exc).__name__)
        raise _not_found() from None

    mime = upstream.headers.get("content-type", "").split(";", 1)[0].strip().lower()
    if upstream.status_code != 200 or mime not in _SERVED_TYPES:
        status = upstream.status_code
        await upstream.aclose()
        await client.aclose()
        # By status only: the store's error text may name the bucket and key.
        if status != 404:
            logger.warning(
                "the branding storage answered %s to a background (type %r)", status, mime
            )
        raise _not_found()

    async def relay():
        try:
            async for chunk in upstream.aiter_bytes():
                yield chunk
        finally:
            await upstream.aclose()
            await client.aclose()

    return StreamingResponse(relay(), media_type=mime, headers=headers)
