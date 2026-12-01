"""The tenant's own desktop background.

A background the tenant's administrator chose for every desktop of the
tenant. A person who chose their own sees theirs; one who chose none sees
this, and without it the desktop's default (GET /prefs/ names which).

    GET    /tenant-background    the image, for anybody signed in to the tenant
    PUT    /tenant-background    the image as the request body
    DELETE /tenant-background

Who may set it
--------------
The Admin Console's backend calls PUT and DELETE directly on the cluster
network, not through the edge, with the person's own token. The token is
verified here like any other (app/core/auth.py), no header that names a
person is read, and the caller must hold `can_set_policy` on this tenant as
the usher answers it: the relation the tenant's other settings are saved
under.

What is taken
-------------
A PNG, JPEG, WebP or GIF of at most 5 MiB, judged by its bytes. The declared
type is not read.
"""

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status

from app.api.routes.prefs import background_response
from app.core.auth import get_current_user, get_signed_in_user
from app.core.config import Settings, get_settings
from app.core.tenant import resolve_user_context
from app.services.shell_prefs_store import (
    MAX_BACKGROUND_BYTES,
    clear_tenant_background,
    get_tenant_background,
    set_tenant_background,
)

router = APIRouter(tags=["tenant-background"])

# The relation asked of whoever sets or removes the tenant's background.
SETS_BACKGROUND = "can_set_policy"

_TOO_LARGE = "A background is at most 5 MiB"


def _require_right(user: dict, settings: Settings) -> None:
    if settings.auth_disabled:
        return
    relations = user.get("relations")
    if isinstance(relations, dict) and relations.get(SETS_BACKGROUND) is True:
        return
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Setting the workspace's background requires the right to change the workspace's settings",
    )


async def _body(request: Request) -> bytes:
    """The request body, refused as soon as it is larger than a background may be."""
    declared = request.headers.get("content-length", "")
    if declared.isdigit() and int(declared) > MAX_BACKGROUND_BYTES:
        raise HTTPException(status_code=413, detail=_TOO_LARGE)
    data = bytearray()
    async for chunk in request.stream():
        data += chunk
        if len(data) > MAX_BACKGROUND_BYTES:
            raise HTTPException(status_code=413, detail=_TOO_LARGE)
    return bytes(data)


@router.get("/tenant-background")
def get_background(
    request: Request,
    v: str | None = None,
    user: dict = Depends(get_signed_in_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """The image. Asks nothing of what the person holds: it is the same for
    anybody signed in to this tenant."""
    stored = get_tenant_background(resolve_user_context(user, settings))
    if stored is None:
        raise HTTPException(status_code=404, detail="The workspace has no background of its own")
    data, mime = stored
    return background_response(request, v, data, mime)


@router.put("/tenant-background", status_code=status.HTTP_204_NO_CONTENT)
async def put_background(
    request: Request,
    user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> None:
    _require_right(user, settings)
    data = await _body(request)
    try:
        set_tenant_background(resolve_user_context(user, settings), data, user.get("sub"))
    except ValueError as exc:
        raise HTTPException(status_code=415, detail="Upload a JPEG, PNG, WebP or GIF image") from exc


@router.delete("/tenant-background", status_code=status.HTTP_204_NO_CONTENT)
def delete_background(
    user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> None:
    _require_right(user, settings)
    clear_tenant_background(resolve_user_context(user, settings))
