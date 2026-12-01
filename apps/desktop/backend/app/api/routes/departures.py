"""A person of this tenant's realm was removed: their rows go.

The desktop cannot ask the realm who exists, so the platform tells it
(gentian-os#1512): the operator posts {"sub": "<id>"} here, signed
"X-Gentian-Signature: t=<unix>,sig=<hex HMAC-SHA256 over "<t>.<body>">" with
the tenant's departures key, and posts it again until it is answered with a
2xx. The route is at /platform/v1/departures, outside the prefix the edge
routes: it is reached from inside the cluster and from nowhere else.

What goes is what this desktop keeps for that person alone in its tenant:
their settings and wallpaper (user_shell_prefs), their own tile pictures
(person_tiles) and the notices they dismissed (admin_notification_dismissals).
Rows of the whole tenant and of every other person stay. Telling it twice
removes nothing more.
"""

from __future__ import annotations

import hashlib
import hmac
import logging
import time
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response, status
from pydantic import BaseModel, ConfigDict, StringConstraints, ValidationError
from sqlalchemy import delete

from app.core.config import Settings, get_settings
from app.db.tenant_engine import get_tenant_db_session
from app.models.admin_notification import AdminNotificationDismissalRow
from app.models.tile_image import PersonTileRow
from app.models.user_shell_prefs import UserShellPrefsRow

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/departures", tags=["departures"])

SIGNATURE_HEADER = "X-Gentian-Signature"
# How far a signature's time may be from now: how long a captured request
# stays replayable. Replaying one removes nothing more.
WINDOW_SECONDS = 5 * 60
_MAX_BODY_BYTES = 4 * 1024
_UNPROCESSABLE = 422


class Departure(BaseModel):
    model_config = ConfigDict(extra="ignore")

    # The person's id in the realm: the sub of their tokens.
    sub: Annotated[str, StringConstraints(min_length=1, max_length=128)]


def _key(settings: Settings) -> bytes:
    if settings.departures_key_file:
        try:
            key = Path(settings.departures_key_file).read_text(encoding="utf-8").strip()
        except OSError:
            key = ""
        if key:
            return key.encode("utf-8")
    if settings.departures_key is not None:
        return settings.departures_key.get_secret_value().strip().encode("utf-8")
    return b""


def _verified(key: bytes, header: str | None, body: bytes, now: float) -> bool:
    fields = dict(part.partition("=")[::2] for part in (header or "").split(","))
    t, sig = fields.get("t", ""), fields.get("sig", "")
    if not t.isdigit() or not sig:
        return False
    if abs(now - int(t)) > WINDOW_SECONDS:
        return False
    expected = hmac.new(key, t.encode("ascii") + b"." + body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(sig.encode("utf-8"), expected.encode("ascii"))


def remove_person(tenant: str, sub: str) -> None:
    """Delete what this desktop keeps for one person of the tenant."""
    with get_tenant_db_session(tenant) as session:
        session.execute(
            delete(UserShellPrefsRow).where(UserShellPrefsRow.tenant == tenant, UserShellPrefsRow.user_sub == sub)
        )
        session.execute(
            delete(PersonTileRow).where(PersonTileRow.tenant == tenant, PersonTileRow.user_sub == sub)
        )
        # Dismissals carry no tenant: the schema is the tenant's, and an id
        # is the realm's.
        session.execute(delete(AdminNotificationDismissalRow).where(AdminNotificationDismissalRow.user_sub == sub))


@router.post(
    "",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    # The body is read here, not by the framework: the signature is over its
    # bytes, and a caller without the key is told nothing about its shape.
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {"application/json": {"schema": Departure.model_json_schema()}},
        }
    },
)
async def person_departed(
    request: Request,
    signature: Annotated[str | None, Header(alias=SIGNATURE_HEADER)] = None,
    settings: Settings = Depends(get_settings),
) -> Response:
    key = _key(settings)
    if not key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="this desktop was given no departures key",
        )
    tenant = settings.gentian_tenant
    if not tenant:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="This desktop was not told which workspace it serves.",
        )
    raw = await request.body()
    if len(raw) > _MAX_BODY_BYTES:
        raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="too large")
    if not _verified(key, signature, raw, time.time()):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="the platform's signature is required")
    try:
        departure = Departure.model_validate_json(raw)
    except ValidationError as exc:
        raise HTTPException(status_code=_UNPROCESSABLE, detail="a departure names a sub") from exc

    remove_person(tenant, departure.sub)
    logger.info("removed the desktop's rows of a departed person of tenant %s", tenant)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
