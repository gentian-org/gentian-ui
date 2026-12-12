"""Integrations, platform security, how much customization is carried, and
what the cluster last reported about itself.

Four screens, all reads of live state, all relayed from the usher. What an
app may consume from another, what the cluster permits to escape its default
security posture, and which carried changes want attention are each computed
by the operator from the CRs it reconciles — not here, and not by the screen,
because a second implementation of any of them is a second answer to the same
question.

The writes are commits, and the director's. Changing what an app may consume is declared state,
committed under `can_grant`; changing which pod-security waivers the cluster
permits is the security officer's (`can_approve`), who also approves each
install's grant, so an ordinary platform administrator is refused it. That
refusal is correct and the screen should say so.
"""

import json
from urllib.parse import quote

from fastapi import APIRouter, Body, Depends, Query, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core import director
from app.core.auth import bearer_of, get_current_user
from app.core.config import Settings, get_settings

router = APIRouter(prefix="/admin", tags=["platform"])
_bearer = HTTPBearer(auto_error=False)


@router.get("/integrations")
async def integrations(
    tenant: str | None = Query(default=None),
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """What this tenant's apps consume from each other.

    `effectiveAccess` is the join worth reading: for each binding, what it
    asks for against what the grant permits, with anything ungranted named.
    A binding asking for more than its grant will not do what its author
    expected, and nothing else reports that.
    """
    return await director.read(
        settings,
        f"/v1/tenants/{tenant or settings.tenant_id}/integrations",
        bearer_of(credentials),
    )


@router.get("/platform/security-policy")
async def platform_security_policy(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """What the cluster permits to escape its default posture, and what the
    catalog asks of it. The difference between the two lists is the point:
    a profile asking for something not permitted is refused at deploy time,
    and seeing that before installing beats finding out afterwards.

    Two services answer, because the screen does two things with it. What
    the catalog asks for is the cluster's view and the usher's. The
    allowlist is the list the screen EDITS, so it is the one git declares,
    which is the director's: read from the cluster it would be the last thing
    that synced, and an edit made on top of that would drop a change
    committed a moment earlier. The answer is the usher's with the declared
    allowlist in its place. Either service's refusal is passed through as it
    came, the usher's first.
    """
    path = f"/v1/clusters/{director.cluster(settings)}/platform-security"
    token = bearer_of(credentials)
    live = await director.read(settings, path, token)
    if live.status_code != 200:
        return live
    declared = await director.forward(settings, "GET", path, token)
    if declared.status_code != 200:
        return declared
    body = json.loads(live.body)
    body["allowedMacWaivers"] = json.loads(declared.body).get("allowedMacWaivers") or []
    return Response(content=json.dumps(body), status_code=200, media_type="application/json")


@router.get("/platform/customization-debt")
async def customization_debt(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """How much the cluster is carrying above stock, and which of it wants
    attention. L0 is "we changed nothing" and is not counted as carried."""
    return await director.read(
        settings,
        f"/v1/clusters/{director.cluster(settings)}/customizations",
        bearer_of(credentials),
    )


@router.get("/platform/usage-statistics")
async def usage_statistics(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """What the cluster last reported about itself, exactly as it was sent,
    and what became of the attempt; `{"enabled": false}` on a cluster that
    does not report. Read under `can_audit` on the cluster, which the usher
    decides: its refusal comes back as it is."""
    return await director.read(
        settings,
        f"/v1/clusters/{director.cluster(settings)}/usage-statistics",
        bearer_of(credentials),
    )


@router.put("/grants/{app}")
async def set_grant(
    app: str,
    body: dict,
    tenant: str | None = Query(default=None),
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """A WRITE of declared state: what this app may consume, and which apps
    may consume from it. Answers a commit."""
    return await director.forward(
        settings,
        "PUT",
        f"/v1/tenants/{tenant or settings.tenant_id}/grants/{app}",
        bearer_of(credentials),
        json_body=body,
    )


@router.delete("/grants/{app}")
async def clear_grant(
    app: str,
    tenant: str | None = Query(default=None),
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """Withdraw everything it permitted."""
    return await director.forward(
        settings,
        "DELETE",
        f"/v1/tenants/{tenant or settings.tenant_id}/grants/{app}",
        bearer_of(credentials),
    )


@router.put("/platform/security-policy")
async def set_platform_security_policy(
    body: dict,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """Which pod-security waivers the cluster permits. The security officer's
    (`can_approve`): a 403 here means the caller is not the security officer,
    not that the screen is broken."""
    return await director.forward(
        settings,
        "PUT",
        f"/v1/clusters/{director.cluster(settings)}/platform-security/waivers",
        bearer_of(credentials),
        json_body=body,
    )


@router.get("/authorization")
async def authorization(
    tenant: str | None = Query(default=None),
    scope: str = Query(default="tenant"),
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """Who holds which role here, and what each role carries.

    Read-only, and that is the point of it existing at all: it replaces the
    idea of exposing OpenFGA's own playground, which is a development tool
    with a write surface. Anything a person wants to change is changed on the
    other screens, through the director, and lands in git or in Keycloak.

    Two scopes, because they answer to different relations. A tenant's
    bindings are the tenant's, read under `can_view`. The cluster's are read
    under `can_audit`, which is the security officer's and the auditor's. A
    tenant administrator asking for the cluster's is refused by the director,
    and that refusal is correct rather than a gap in this screen.

    The director resolves the model's derivations, so a role arrives with the
    permissions it carries. Without that a reader sees `admin` and has to go
    and read `model.fga` to learn what it means.
    """
    if scope == "cluster":
        cluster = settings.cluster_id
        if not cluster:
            # No cluster id configured means no object to ask about. Saying so
            # is better than asking the usher about the empty string.
            return Response(
                status_code=501,
                media_type="application/json",
                content='{"detail":"this console does not know which cluster it serves; '
                'set GENTIAN_CLUSTER_ID"}',
            )
        path = f"/v1/clusters/{cluster}/authorization"
    else:
        path = f"/v1/tenants/{tenant or settings.tenant_id}/authorization"
    return await director.read(settings, path, bearer_of(credentials))


# --- A tenant's own positions -------------------------------------------------
#
# What a position is -- its title, the roles it holds, the positions it
# includes -- is declared at the director, which commits it. Who holds one is
# given at the registrar (people.py). The three positions every tenant has are
# listed by the director and are not declared here.


def _positions_path(settings: Settings, tenant: str | None, name: str | None = None) -> str:
    path = f"/v1/tenants/{tenant or settings.tenant_id}/positions"
    return path if name is None else f"{path}/{quote(name, safe='')}"


@router.get("/positions")
async def positions(
    tenant: str | None = Query(default=None),
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """The positions every tenant has, by name, and the tenant's own."""
    return await director.forward(
        settings, "GET", _positions_path(settings, tenant), bearer_of(credentials)
    )


@router.put("/positions/{name}")
async def set_position(
    name: str,
    payload: dict = Body(...),
    tenant: str | None = Query(default=None),
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """Declare one of the tenant's own positions, new or changed."""
    body = {k: payload[k] for k in ("title", "description", "includes", "roles") if k in payload}
    return await director.forward(
        settings,
        "PUT",
        _positions_path(settings, tenant, name),
        bearer_of(credentials),
        json_body=body,
    )


@router.delete("/positions/{name}")
async def remove_position(
    name: str,
    tenant: str | None = Query(default=None),
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """Take one position out of the tenant's declaration."""
    return await director.forward(
        settings, "DELETE", _positions_path(settings, tenant, name), bearer_of(credentials)
    )


# --- A tenant's teams ---------------------------------------------------------
#
# What a team is -- its title and the roles its members hold on apps -- is
# declared at the director, which commits it. Who is in a team and who leads
# it is given at the registrar (people.py).


def _teams_path(settings: Settings, tenant: str | None, name: str | None = None) -> str:
    path = f"/v1/tenants/{tenant or settings.tenant_id}/teams"
    return path if name is None else f"{path}/{quote(name, safe='')}"


@router.get("/teams")
async def teams(
    tenant: str | None = Query(default=None),
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """The teams the tenant declares."""
    return await director.forward(
        settings, "GET", _teams_path(settings, tenant), bearer_of(credentials)
    )


@router.put("/teams/{name}")
async def set_team(
    name: str,
    payload: dict = Body(...),
    tenant: str | None = Query(default=None),
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """Declare one of the tenant's teams, new or changed."""
    body = {k: payload[k] for k in ("title", "description", "roles") if k in payload}
    return await director.forward(
        settings,
        "PUT",
        _teams_path(settings, tenant, name),
        bearer_of(credentials),
        json_body=body,
    )


@router.delete("/teams/{name}")
async def remove_team(
    name: str,
    tenant: str | None = Query(default=None),
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """Take one team out of the tenant's declaration."""
    return await director.forward(
        settings, "DELETE", _teams_path(settings, tenant, name), bearer_of(credentials)
    )


# --- The access page: what a person, a position or an app holds --------------
#
# Three reads of the rights store, the usher's, under `can_manage_users`. The
# console composes nothing here: the usher answers which roles are held
# through which position and which permissions are in effect, and a refusal
# is relayed as it came.


@router.get("/access/people/{person}")
async def access_of_person(
    person: str,
    tenant: str | None = Query(default=None),
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """What one person holds in the tenant and in each of its apps, and through what."""
    path = f"/v1/tenants/{tenant or settings.tenant_id}/access/people/{quote(person, safe='')}"
    return await director.read(settings, path, bearer_of(credentials))


@router.get("/access/positions/{name}")
async def access_of_position(
    name: str,
    tenant: str | None = Query(default=None),
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """What one of the tenant's positions holds, what it includes and who holds it."""
    path = f"/v1/tenants/{tenant or settings.tenant_id}/access/positions/{quote(name, safe='')}"
    return await director.read(settings, path, bearer_of(credentials))


@router.get("/access/apps/{profile}")
async def access_of_app(
    profile: str,
    tenant: str | None = Query(default=None),
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """Who holds which role on one app, and what each role carries."""
    path = f"/v1/tenants/{tenant or settings.tenant_id}/access/apps/{quote(profile, safe='')}"
    return await director.read(settings, path, bearer_of(credentials))
