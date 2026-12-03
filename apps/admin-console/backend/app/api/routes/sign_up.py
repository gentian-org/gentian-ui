"""A sign-up workspace's own options.

How the workspace receives the people who make their own accounts: its
admission (open, capped with seats, approval with the approvers' addresses),
the nightly removal's time, the consents, the waiting pages' and mails'
texts, the form's password and where its people are sent. They are the
workspace's administrators' (can_administer on the tenant); the director
commits them into the tenant's manifest and keeps the cluster's half --
whether sign-up is open, the positions, the component told -- as it is.

Two relays: the caller's own token, the director's answer unchanged, a
refusal included. A body with anything but the workspace's own options is
refused before the director is asked.
"""

from urllib.parse import quote

from fastapi import APIRouter, Depends, Query, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictInt, StrictStr

from app.core import director
from app.core.auth import bearer_of, get_current_user
from app.core.config import Settings, get_settings

router = APIRouter(prefix="/admin/sign-up", tags=["sign-up"])
_bearer = HTTPBearer(auto_error=False)

# A text per language, as the manifest holds it: {"en": "...", "de": "..."}.
Texts = dict[StrictStr, StrictStr]


def _path(settings: Settings, tenant: str | None) -> str:
    return f"/v1/tenants/{quote(tenant or settings.tenant_id, safe='')}/sign-up"


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Approval(_Strict):
    notify: list[StrictStr] = Field(default_factory=list, max_length=8)


class Mail(_Strict):
    subject: Texts | None = None
    body: Texts | None = None


class SignUpTexts(_Strict):
    queued: Texts | None = None
    seatReady: Mail | None = None  # the manifest's own names
    pending: Texts | None = None
    toApprover: Mail | None = None
    approved: Mail | None = None


class Consent(_Strict):
    id: StrictStr
    version: StrictStr
    text: Texts


class Expiry(_Strict):
    at: StrictStr = ""


class Options(_Strict):
    """The workspace's half of spec.signUp. Whether each value is one the
    manifest takes is the director's answer (422 naming the field)."""

    admission: StrictStr = "open"
    seats: StrictInt = 0
    approval: Approval | None = None
    texts: SignUpTexts | None = None
    consents: list[Consent] = Field(default_factory=list, max_length=8)
    expiry: Expiry | None = None
    passwordByLink: StrictBool = False
    home: StrictStr = ""


@router.get("")
async def sign_up(
    tenant: str | None = Query(default=None),
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """The workspace's sign-up options, both halves, as the manifest says."""
    return await director.forward(settings, "GET", _path(settings, tenant), bearer_of(credentials))


@router.put("")
async def set_sign_up(
    body: Options,
    tenant: str | None = Query(default=None),
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """Commits the workspace's own options; what is left out is cleared."""
    return await director.forward(
        settings,
        "PUT",
        _path(settings, tenant),
        bearer_of(credentials),
        json_body=body.model_dump(exclude_none=True),
    )
