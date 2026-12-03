"""Sign-ups that wait to come into the tenant.

A tenant whose sign-up admits by approval (`spec.signUp.admission: approval`)
holds each new account until an administrator approves or refuses it; one
with a seat limit (`capped`) queues the accounts beyond its seats and seats
them at the nightly run. The operator keeps both, the director lists them and
relays the decisions, and it decides who may (can_administer on the tenant).

Three relays, nothing more: the caller's own token, the director's answer
unchanged, a refusal included. Approving applies to a pending account only;
refusing removes the account. The body names the account by its address,
which is how the list names it.
"""

from urllib.parse import quote

from fastapi import APIRouter, Depends, Query, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, ConfigDict, Field, StrictStr

from app.core import director
from app.core.auth import bearer_of, get_current_user
from app.core.config import Settings, get_settings

router = APIRouter(prefix="/admin/sign-ups", tags=["sign-ups"])
_bearer = HTTPBearer(auto_error=False)


def _path(settings: Settings, tenant: str | None, rest: str = "") -> str:
    return f"/v1/tenants/{quote(tenant or settings.tenant_id, safe='')}/sign-ups{rest}"


class Decision(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # The waiting account's address, as the list gives it. Whether it waits
    # is the director's answer (404 when it does not).
    address: StrictStr = Field(min_length=3, max_length=254)


@router.get("")
async def sign_ups(
    tenant: str | None = Query(default=None),
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """The waiting accounts: pending a decision, or queued for a seat with
    their place and when they get it."""
    return await director.forward(settings, "GET", _path(settings, tenant), bearer_of(credentials))


@router.post("/approve")
async def approve(
    body: Decision,
    tenant: str | None = Query(default=None),
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """Let one pending account in."""
    return await director.forward(
        settings,
        "POST",
        _path(settings, tenant, "/actions/approve"),
        bearer_of(credentials),
        json_body={"address": body.address},
    )


@router.post("/refuse")
async def refuse(
    body: Decision,
    tenant: str | None = Query(default=None),
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """Refuse one waiting account. The account is removed."""
    return await director.forward(
        settings,
        "POST",
        _path(settings, tenant, "/actions/refuse"),
        bearer_of(credentials),
        json_body={"address": body.address},
    )
