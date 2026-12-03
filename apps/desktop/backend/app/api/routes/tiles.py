"""The pictures tiles are drawn with, served from inside the cluster.

A tile shows the most specific picture there is (app/services/tile_store.py):
the person's own, else the tenant's for the app, else the profile's. Every
picture the desktop draws comes from this API or from the desktop's own
bundle; nothing is fetched from another origin when a tile is drawn.

    GET    /tiles/{tile}           the picture tile {tile} shows this person
    PUT    /person-tiles/{tile}    this person's own picture for tile {tile}
    DELETE /person-tiles/{tile}
    GET    /tenant-tiles           the apps that have a tenant's picture
    PUT    /tenant-tiles/{app}     the tenant's picture for app {app}
    DELETE /tenant-tiles/{app}

Who may set a tenant's tile
---------------------------
The App Store app's backend calls PUT and DELETE on /tenant-tiles directly on
the cluster network, not through the edge, with the person's own token. So
the token is verified here like any other (app/core/auth.py), no header that
names a person is read, and the caller must hold `can_install_app` on this
tenant as the director answers it: the relation an install is asked for, so
whoever may put an app on the tenant may give it its picture, and nobody else.
"""

import asyncio
import base64
import binascii
import hashlib
import re
import time

import httpx
from fastapi import APIRouter, Depends, HTTPException, Path, Request, Response, status
from fastapi.responses import RedirectResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from starlette.concurrency import run_in_threadpool

from app.core.auth import get_current_user, get_signed_in_user
from app.core.config import Settings, get_settings
from app.core.tenant import resolve_user_context
from app.services import tile_store
from app.services.tile_store import APP_NAME, MAX_TILE_BYTES, TILE_ID, Picture, TileRefused

router = APIRouter(tags=["tiles"])

_bearer = HTTPBearer(auto_error=False)
_TIMEOUT = httpx.Timeout(10.0)
_PNG_DATA_URI = "data:image/png;base64,"
_GLYPH = r"[a-z0-9-]{1,63}"

AppName = Path(pattern=APP_NAME)
TileId = Path(pattern=TILE_ID)


def _refused(refusal: TileRefused) -> HTTPException:
    return HTTPException(status_code=refusal.status, detail=refusal.detail)


async def _body(request: Request) -> bytes:
    """The request body, refused as soon as it is larger than a tile may be."""
    declared = request.headers.get("content-length", "")
    if declared.isdigit() and int(declared) > MAX_TILE_BYTES:
        raise HTTPException(status_code=413, detail="A tile is at most 1 MiB")
    data = bytearray()
    async for chunk in request.stream():
        data += chunk
        if len(data) > MAX_TILE_BYTES:
            raise HTTPException(status_code=413, detail="A tile is at most 1 MiB")
    return bytes(data)


def _content_type(request: Request) -> str:
    return request.headers.get("content-type", "").split(";", 1)[0].strip().lower()


# How long a browser keeps a picture. An address the tile list versioned
# (`?v=`) changes when the picture does, so it is kept for a day; an
# unversioned one for five minutes.
VERSIONED_MAX_AGE = 86400
UNVERSIONED_MAX_AGE = 300


def _etag(picture: Picture) -> str:
    return '"' + hashlib.sha256(picture.data).hexdigest()[:32] + '"'


def _picture(picture: Picture, request: Request, versioned: bool = False) -> Response:
    """The picture, or 304 when the browser holds these bytes already: a
    browser that revalidates a picture it kept is not sent it again."""
    max_age = VERSIONED_MAX_AGE if versioned else UNVERSIONED_MAX_AGE
    etag = _etag(picture)
    headers = {
        "Cache-Control": f"private, max-age={max_age}",
        "ETag": etag,
        "X-Content-Type-Options": "nosniff",
    }
    held = request.headers.get("if-none-match", "")
    if etag in (tag.strip().removeprefix("W/") for tag in held.split(",")) or held.strip() == "*":
        return Response(status_code=status.HTTP_304_NOT_MODIFIED, headers=headers)
    return Response(content=picture.data, media_type=picture.mime, headers=headers)


def _sub(user: dict) -> str:
    return str(user.get("sub") or "anonymous")


# ── the tenant's ────────────────────────────────────────────────────────────


def _require_install_right(user: dict, settings: Settings) -> None:
    if settings.auth_disabled:
        return
    relations = user.get("relations")
    if isinstance(relations, dict) and relations.get("can_install_app") is True:
        return
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Setting an app's tile for the workspace requires the right to install apps",
    )


@router.get("/tenant-tiles")
async def list_tenant_tiles(
    user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> dict:
    """The apps that have a tenant's tile, and when each was set. The App
    Store reads it to find a picture it once set and the desktop no longer
    has: after a restore, the desktop's database is what the bundle held."""
    _require_install_right(user, settings)
    return {"apps": tile_store.tenant_tile_versions(resolve_user_context(user, settings))}


@router.put("/tenant-tiles/{app}", status_code=status.HTTP_204_NO_CONTENT)
async def put_tenant_tile(
    request: Request,
    app: str = AppName,
    user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> None:
    _require_install_right(user, settings)
    if _content_type(request) != tile_store.PNG:
        raise HTTPException(status_code=415, detail="A workspace's tile is sent as image/png")
    data = await _body(request)
    try:
        tile_store.check_tenant_tile(data)
    except TileRefused as refusal:
        raise _refused(refusal) from refusal
    tile_store.set_tenant_tile(resolve_user_context(user, settings), app, data, user.get("sub"))


@router.delete("/tenant-tiles/{app}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_tenant_tile(
    app: str = AppName,
    user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> None:
    _require_install_right(user, settings)
    tile_store.clear_tenant_tile(resolve_user_context(user, settings), app)


# ── a person's ──────────────────────────────────────────────────────────────


@router.put("/person-tiles/{tile_id:path}", status_code=status.HTTP_200_OK)
async def put_person_tile(
    request: Request,
    tile_id: str = TileId,
    user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> dict:
    """The picture this person chose for one of their tiles.

    Answers the address the desktop draws it from, versioned so a browser
    that cached the last one asks again.
    """
    data = await _body(request)
    try:
        mime = tile_store.check_person_tile(data, _content_type(request))
    except TileRefused as refusal:
        raise _refused(refusal) from refusal
    stamp = tile_store.set_person_tile(
        resolve_user_context(user, settings), _sub(user), tile_id, data, mime
    )
    return {"url": f"{settings.api_v1_str}/tiles/{tile_id}?v=p{stamp}"}


@router.delete("/person-tiles/{tile_id:path}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_person_tile(
    tile_id: str = TileId,
    user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> None:
    tile_store.clear_person_tile(resolve_user_context(user, settings), _sub(user), tile_id)


# ── which one a tile shows ──────────────────────────────────────────────────


# The usher's answer, kept briefly per token. A desktop load asks for every
# tile's picture at once, and each picture whose tenant or profile picture
# depends on the catalog would otherwise ask the usher for the whole of it.
# Kept per token, so nobody is answered with what another person may open.
CATALOG_TTL = 30.0
_CATALOGS_MAX = 1024
_catalogs: dict[str, tuple[float, asyncio.Future]] = {}


async def _ask_usher(token: str, settings: Settings) -> list[dict] | None:
    url = f"{settings.usher_url.rstrip('/')}/v1/tenants/{settings.gentian_tenant}/tiles"
    try:
        async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
            answer = await client.get(url, headers={"Authorization": f"Bearer {token}"})
    except httpx.RequestError:
        return None
    if answer.status_code != 200:
        return None
    try:
        tiles = answer.json().get("tiles") or []
    except (ValueError, AttributeError):
        return None
    return [t for t in tiles if isinstance(t, dict)] if isinstance(tiles, list) else None


async def _catalog(token: str | None, settings: Settings) -> list[dict] | None:
    """The tiles the usher answers this person for this desktop's tenant, or
    None when it cannot be asked or does not answer. Requests that arrive
    together share one question; a failed answer is not kept."""
    if not settings.usher_url or not settings.gentian_tenant or not token:
        return None
    key = hashlib.sha256(token.encode()).hexdigest()
    now = time.monotonic()
    kept = _catalogs.get(key)
    if kept is not None and kept[0] > now:
        if kept[1].done():
            return kept[1].result()
        if kept[1].get_loop() is asyncio.get_running_loop():
            return await asyncio.shield(kept[1])
    if len(_catalogs) >= _CATALOGS_MAX:
        for stale in [k for k, (until, _) in _catalogs.items() if until <= now]:
            del _catalogs[stale]
        if len(_catalogs) >= _CATALOGS_MAX:
            _catalogs.clear()
    answer: asyncio.Future = asyncio.ensure_future(_ask_usher(token, settings))
    _catalogs[key] = (now + CATALOG_TTL, answer)
    tiles = await asyncio.shield(answer)
    if tiles is None and _catalogs.get(key, (0, None))[1] is answer:
        del _catalogs[key]
    return tiles


def _names(tiles: list[dict]) -> list[str]:
    return [t["name"] for t in tiles if isinstance(t.get("name"), str)]


def _profile_picture(tile_id: str, tiles: list[dict] | None) -> Picture | str | None:
    """The profile's own picture for a tile, from the catalog: PNG bytes,
    the name of one of the desktop's own glyphs, or None. A picture in any
    other form is not drawn."""
    icon = next(
        (t.get("icon") for t in tiles or [] if f"kernel-{t.get('name')}" == tile_id),
        None,
    )
    if not isinstance(icon, str):
        return None
    if icon.startswith(_PNG_DATA_URI):
        try:
            data = base64.b64decode(icon[len(_PNG_DATA_URI) :], validate=True)
        except (binascii.Error, ValueError):
            return None
        return Picture(data, tile_store.PNG) if tile_store.sniff(data) == tile_store.PNG else None
    return icon if re.fullmatch(_GLYPH, icon) else None


def _stored_picture(tenant: str, sub: str, tile_id: str) -> tuple[Picture | None, str | None]:
    """The person's picture for the tile, else the tenant's for its app, and
    that app. Blocking database reads, run off the event loop."""
    picture = tile_store.person_tile(tenant, sub, tile_id)
    if picture is not None:
        return picture, None
    app = tile_store.app_of(tile_id, tenant)
    return (tile_store.tenant_tile(tenant, app), app) if app is not None else (None, None)


@router.get("/tiles/{tile_id:path}")
async def get_tile(
    request: Request,
    tile_id: str = TileId,
    v: str | None = None,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    user: dict = Depends(get_signed_in_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """The picture tile `tile_id` shows this person: theirs, else the
    tenant's for the app it is the main entry of, else the profile's.

    Asks nothing of what the person holds: which tiles they may open is the
    usher's answer to the tile list, and a picture is the same for anybody
    signed in to this tenant."""
    tenant = resolve_user_context(user, settings)
    token = credentials.credentials if credentials else None
    tiles: list[dict] | None = None
    picture, app = await run_in_threadpool(_stored_picture, tenant, _sub(user), tile_id)
    # Off an app's main entry the tenant's picture is shown only where the
    # app has none, which the catalog says.
    if picture is not None and app is not None and not tile_store.is_main_entry(tile_id):
        tiles = await _catalog(token, settings)
        if tiles is None or tile_store.pictured_app_of(tile_id, tenant, _names(tiles)) != app:
            picture = None
    if picture is not None:
        return _picture(picture, request, versioned=bool(v))
    if tiles is None:
        tiles = await _catalog(token, settings)
    default = _profile_picture(tile_id, tiles)
    if isinstance(default, Picture):
        return _picture(default, request)
    if isinstance(default, str):
        return RedirectResponse(f"/tiles/{default}.png", status_code=307)
    raise HTTPException(status_code=404, detail="This tile has no picture")
