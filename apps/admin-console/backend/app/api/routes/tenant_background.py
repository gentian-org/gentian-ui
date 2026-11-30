"""The tenant's own desktop background, beside its other settings.

The image every desktop of the tenant shows a person who chose none of their
own. The desktop keeps it, in the tenant's own database, and serves it; this
console keeps no copy and relays to the desktop's API on the cluster network,
with the caller's own token. The desktop verifies that token itself and
decides who may set the image (`can_set_policy` on the tenant) and which
bytes it takes; its answer comes back unchanged, a refusal included.

A console reaches the desktop of its own tenant and no other. Asked about
another tenant -- a platform administrator looking at one from the platform's
console -- it answers 409 and says where the image is set.
"""

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.auth import bearer_of, get_current_user
from app.core.config import Settings, get_settings

router = APIRouter(prefix="/admin", tags=["tenant-background"])
_bearer = HTTPBearer(auto_error=False)
_TIMEOUT = httpx.Timeout(30.0)

# The most the desktop takes. Checked here as well, so that a larger body is
# refused before it is held in this process.
MAX_BACKGROUND_BYTES = 5 * 1024 * 1024
_PATH = "/api/v1/tenant-background"


def _desktop_url(settings: Settings, tenant: str | None) -> str:
    if tenant and tenant != settings.tenant_id:
        raise HTTPException(
            status_code=409,
            detail="A workspace's desktop background is set in that workspace's own Admin Console.",
        )
    if not settings.desktop_api_url:
        raise HTTPException(
            status_code=503,
            detail="The desktop is not configured for this component: DESKTOP_API_URL "
            "(the chart value desktop.url) is not set.",
        )
    return f"{settings.desktop_api_url.rstrip('/')}{_PATH}"


async def _ask(method: str, url: str, token: str, content: bytes | None = None) -> Response:
    try:
        async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
            upstream = await client.request(
                method, url, content=content, headers={"Authorization": f"Bearer {token}"}
            )
    except httpx.RequestError as exc:
        raise HTTPException(status_code=502, detail=f"The desktop is unreachable: {exc}") from exc
    headers = {"X-Content-Type-Options": "nosniff"}
    if method == "GET":
        # The console shows the image as it is now, each time it is opened.
        headers["Cache-Control"] = "no-store"
    return Response(
        content=upstream.content,
        status_code=upstream.status_code,
        media_type=upstream.headers.get("content-type"),
        headers=headers,
    )


async def _body(request: Request) -> bytes:
    declared = request.headers.get("content-length", "")
    if declared.isdigit() and int(declared) > MAX_BACKGROUND_BYTES:
        raise HTTPException(status_code=413, detail="A background is at most 5 MiB")
    data = bytearray()
    async for chunk in request.stream():
        data += chunk
        if len(data) > MAX_BACKGROUND_BYTES:
            raise HTTPException(status_code=413, detail="A background is at most 5 MiB")
    return bytes(data)


@router.get("/tenant-background")
async def tenant_background(
    tenant: str | None = Query(default=None),
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """The image, or 404 while the tenant has none of its own."""
    return await _ask("GET", _desktop_url(settings, tenant), bearer_of(credentials))


@router.put("/tenant-background")
async def set_tenant_background(
    request: Request,
    tenant: str | None = Query(default=None),
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """The image as the request body: a PNG, JPEG, WebP or GIF."""
    url = _desktop_url(settings, tenant)
    return await _ask("PUT", url, bearer_of(credentials), await _body(request))


@router.delete("/tenant-background")
async def remove_tenant_background(
    tenant: str | None = Query(default=None),
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    return await _ask("DELETE", _desktop_url(settings, tenant), bearer_of(credentials))
