"""The tenant's installed apps: what git declares of them, and what is done to one.

Administering an app is this console's. The desktop shows what a person may
open and opens it; nothing there installs, removes or grants. Nothing here
installs either: an app arrives from the App Store, or by command where a
cluster has none. What this screen does is look after the ones that are there.

Every route is a relay for the tenant this console runs in. The person's own
token goes to the director, which asks whether they may, and its status and
body come back as they are -- a refusal included. This module decides nothing
about who may do what.

What the cluster has made of the apps -- running or not, and why -- is the
usher's to answer and is read beside this (`/admin/apps/status`, in admin.py).
The two are joined on the screen, and where they disagree the screen says so.
"""

import re
from typing import Literal

import httpx
from fastapi import APIRouter, Depends, HTTPException, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictStr

from app.core import director
from app.core.auth import bearer_of, get_current_user
from app.core.config import Settings, get_settings

router = APIRouter(prefix="/admin/apps", tags=["apps"])
_bearer = HTTPBearer(auto_error=False)

# An app's name, or an entry's, as the director accepts it. Checked here because it lands in a
# URL path: a name with a dot-dot in it would address a different route of the
# director than the one written below. Not an authorization check.
_NAME = re.compile(r"^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$")

# A purge is one request, answered when it is over: the operator gives itself
# four and a half minutes and the director waits five for it. This relay waits
# longer than both, so what arrives is always the director's own answer -- done,
# stopped and saying where, or its 504 -- and never this relay giving up first.
PURGE_TIMEOUT_SECONDS = 330.0
_PURGE_TIMEOUT = httpx.Timeout(15.0, read=PURGE_TIMEOUT_SECONDS)


def _name(value: str) -> str:
    if not _NAME.match(value):
        raise HTTPException(status_code=400, detail="That is not a valid app name.")
    return value


@router.get("")
async def declared(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """What git says this tenant has installed: each app's pinned build, its
    add-ons, and the positions it is given to."""
    return await director.forward(
        settings, "GET", f"/v1/tenants/{settings.tenant_id}/apps", bearer_of(credentials)
    )


@router.get("/privileges")
async def privileges(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """What has been approved for this tenant's apps beyond the default
    posture, by whom and why. A read."""
    return await director.forward(
        settings, "GET", f"/v1/tenants/{settings.tenant_id}/privileges", bearer_of(credentials)
    )


class PrivilegeApproval(BaseModel):
    """What the approver states in the console: a comment if they leave
    one, and optionally until when. Who they are and when they answered come from the call, at the
    director. A field this does not name is refused rather than dropped."""

    model_config = ConfigDict(extra="forbid")

    # A comment the approver may leave.
    reason: StrictStr | None = None
    # RFC 3339. Absent: the approval stands until somebody withdraws it.
    expiresAt: StrictStr | None = None
    # For an egress request whose installation chooses its destinations: the
    # hosts the approval opens. Whether each is a host is the director's
    # answer.
    hosts: list[StrictStr] | None = Field(default=None, max_length=64)


@router.put("/privileges/{install}/{kind}/{name}")
async def approve_privilege(
    install: str,
    kind: Literal["egress", "podSecurity", "clusterRoles"],
    name: str,
    body: PrivilegeApproval,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """Answer one request an app's profile makes beyond the default posture.
    A commit: the platform then gives the app what it asked for, and the app,
    which waited, goes on.

    The director's approval for this console's tenant, as the person. Whether
    they may is the director's to decide by the kind -- an egress request is
    the tenant administrator's, a podSecurity or clusterRoles one the
    cluster's security officer's -- and its answer arrives as it is.
    """
    return await director.forward(
        settings,
        "PUT",
        f"/v1/tenants/{settings.tenant_id}/privileges/{_name(install)}/{kind}/{_name(name)}",
        bearer_of(credentials),
        json_body=body.model_dump(exclude_none=True),
    )


@router.delete("/privileges/{install}/{kind}/{name}")
async def withdraw_privilege(
    install: str,
    kind: Literal["egress", "podSecurity", "clusterRoles"],
    name: str,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """Take back one approval. A commit: the app's request waits for an
    answer again, and the platform takes away what the approval gave.

    The director's withdrawal for this console's tenant, as the person, with
    no body. Whoever may approve the kind may withdraw it; that is the
    director's to decide, and its answer arrives as it is.
    """
    return await director.forward(
        settings,
        "DELETE",
        f"/v1/tenants/{settings.tenant_id}/privileges/{_name(install)}/{kind}/{_name(name)}",
        bearer_of(credentials),
    )


@router.get("/exposures")
async def exposures(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """What this tenant's apps ask to have on the internet, and what of it was
    approved: each entry's address, its paths, whether anybody signs in, and
    by whom and until when it was approved. A read, of what git declares."""
    return await director.forward(
        settings, "GET", f"/v1/tenants/{settings.tenant_id}/exposures", bearer_of(credentials)
    )


class ExposureApproval(BaseModel):
    """What an approval of one entry may say, and nothing else.

    The fields the director's approval reads that a person decides in the
    console's dialog, and the kind of entry the dialog showed them. A field this does not name is refused here rather than
    dropped, so nothing reaches the director that the dialog did not show --
    its review date among them, which stays the director's default. The types
    are strict: a word that merely looks like a yes is not the acknowledgment
    of the main address's rule.
    """

    model_config = ConfigDict(extra="forbid")

    # The kind of entry the dialog showed, as the director's read named it.
    # The director refuses the approval if the entry declares another, so
    # what is approved is what was shown; it records the kind itself.
    kind: (
        Literal[
            "public",
            "publicAppCredential",
            "publicAppSignIn",
            "publicAppSession",
            "signInAppAuthorization",
            "tokenEntry",
            "bridgeWay",
        ]
        | None
    ) = None
    # When the entry is taken down again, RFC 3339. Absent: it stays until
    # somebody withdraws it.
    expiresAt: StrictStr | None = None
    # Why this is public, in the approver's words.
    reason: StrictStr | None = None
    # The entry is approved for the cluster's main address.
    apex: StrictBool | None = None
    # The approver says the director's rule for the main address is true of
    # the site. Only what the person sent travels; nothing here sets it.
    acknowledgeMainAddressRule: StrictBool | None = None
    # On a token entry: further addresses a program may be sent back to after
    # sign-in, beside the profile's. The director decides what an address is
    # and refuses them on any other kind of entry; here only their number is
    # held, to what the director takes.
    clientRedirectURIs: list[StrictStr] | None = Field(default=None, max_length=8)
    # On a way of a home bridge: whether the outside service is only copied
    # into the home, or changes in the home are written back to it as well.
    # The director decides which of the two the way offers and refuses the
    # field on any other kind of entry; an approval without it is one way.
    direction: Literal["oneWay", "twoWay"] | None = None


@router.put("/exposures/{install}/{name}")
async def approve_exposure(
    install: str,
    name: str,
    body: ExposureApproval,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """Approve one entry an app declares for the internet, or review one that
    is approved. A commit: the platform then publishes the entry. The same
    for an entry behind sign-in that asks to keep the app's own Authorization
    header, for which nothing is published.

    The director's approval for this console's tenant, as the person. Whether
    they may is the director's (can_expose), and so is everything else about
    it: that the app is installed and declares the entry, that the main
    address is asked for exactly where the entry is for it, that its rule was
    acknowledged. Every answer arrives as it is, a refusal with its status and
    its words. Only what was given travels.
    """
    return await director.forward(
        settings,
        "PUT",
        f"/v1/tenants/{settings.tenant_id}/exposures/{_name(install)}/{_name(name)}",
        bearer_of(credentials),
        json_body=body.model_dump(exclude_none=True),
    )


@router.delete("/exposures/{install}/{name}")
async def withdraw_exposure(
    install: str,
    name: str,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """Take one entry off the internet, or take back what else was approved
    for it. A commit: the registry's entry goes, and the platform stops
    publishing it, or removes the app's own Authorization header again.

    The director's withdrawal for this console's tenant, as the person, with
    no body. Whether they may is the director's, and its answer arrives as it
    is.
    """
    return await director.forward(
        settings,
        "DELETE",
        f"/v1/tenants/{settings.tenant_id}/exposures/{_name(install)}/{_name(name)}",
        bearer_of(credentials),
    )


@router.get("/retained")
async def retained(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """The apps this tenant no longer has installed that still hold data, and
    which kinds of data each one holds. The cluster's answer, through the
    usher; it is what a purge of each app would destroy."""
    return await director.read(
        settings, f"/v1/tenants/{settings.tenant_id}/apps/retained", bearer_of(credentials)
    )


@router.get("/updates")
async def updates(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """How each of this tenant's apps stands against the newest build its
    catalog offers: the build it runs, the mode it moves under, what keeps it
    where it is, and how its last update ended. The director's report for
    this one tenant."""
    return await director.forward(
        settings, "GET", f"/v1/tenants/{settings.tenant_id}/updates", bearer_of(credentials)
    )


@router.post("/{profile}/update")
async def update(
    profile: str,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """Ask for one app's update: an update that failed is tried once more, and
    an app behind its catalog's newest build is moved to it. Whether this
    person may is the director's to decide; a retry is whoever may install
    here's, a move to a newer build the app's update mode's."""
    return await director.forward(
        settings,
        "POST",
        f"/v1/tenants/{settings.tenant_id}/apps/{_name(profile)}/actions/update",
        bearer_of(credentials),
    )


@router.get("/{profile}/residue")
async def residue(
    profile: str,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """What newer builds of one app left behind on the cluster: the pieces its
    bundle, or an add-on's, brought once and brings no longer.

    The cluster's answer, through the usher, for an app this console's tenant
    has; it is not found for any other. The answer says who may remove the
    pieces (`removableBy`), and the screen follows it: this module decides
    nothing about that.
    """
    return await director.read(
        settings,
        f"/v1/tenants/{settings.tenant_id}/apps/{_name(profile)}/residue",
        bearer_of(credentials),
    )


class ResidueRemoval(BaseModel):
    """One piece, named. `confirm` is the name typed again; without it the
    director answers 428 and says what to type, and that answer is passed on
    like any other."""

    kind: str
    name: str
    namespace: str | None = None
    confirm: str | None = None


@router.post("/{profile}/residue/remove")
async def remove_residue(
    profile: str,
    body: ResidueRemoval,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """Delete one piece a newer build of an app left on the cluster. An
    action, not a commit, and not undone.

    The director's action for this console's tenant and this app. It refuses
    on a cluster that carries more than one user tenant (403: the pieces are
    every tenant's), and the cluster deletes only a piece that is on its list
    for this app at that moment (409 with the reason otherwise). Every answer
    arrives as it is; only what was given travels, so an absent namespace or
    confirmation stays absent.
    """
    return await director.forward(
        settings,
        "POST",
        f"/v1/tenants/{settings.tenant_id}/apps/{_name(profile)}/actions/remove-residue",
        bearer_of(credentials),
        json_body=body.model_dump(exclude_none=True),
    )


@router.get("/{profile}/settings")
async def app_settings(
    profile: str,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """The settings one installed app's profile declares: each with what it
    means, its default, what the administrator set and what applies. A read,
    of what git declares; an app that declares none answers an empty list."""
    return await director.forward(
        settings,
        "GET",
        f"/v1/tenants/{settings.tenant_id}/apps/{_name(profile)}/settings",
        bearer_of(credentials),
    )


class AppSettingsBody(BaseModel):
    """The values an administrator states for an app's settings, by the
    setting's name. A null takes the administrator's value away, so the
    setting is at its default again; a setting that is not named stays as it
    is. Every value is a string, as the director serves and takes them: a
    switch is "true" or "false", a number its decimal digits. A field this
    does not name is refused rather than dropped, and so is a value of
    another type; whether a string is one the setting takes is the
    director's answer."""

    model_config = ConfigDict(extra="forbid")

    values: dict[StrictStr, StrictStr | None] = Field(max_length=64)


@router.put("/{profile}/settings")
async def set_app_settings(
    profile: str,
    body: AppSettingsBody,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """State values for one installed app's settings. A commit, of all the
    values named or of none.

    The director's write for this console's tenant, as the person. Whether
    they may is the director's, and so is whether each value is one its
    setting takes: a refusal arrives with its status and its words. Exactly
    what was given travels, a null included -- it is what takes a value away.
    """
    return await director.forward(
        settings,
        "PUT",
        f"/v1/tenants/{settings.tenant_id}/apps/{_name(profile)}/settings",
        bearer_of(credentials),
        json_body={"values": body.values},
    )


class PositionsBody(BaseModel):
    """The positions an app is given to. Required: a request that did not
    say is not one to guess at. An empty list gives the app to no position."""

    positions: list[StrictStr]


@router.put("/{profile}/access")
async def set_access(
    profile: str,
    body: PositionsBody,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """State the positions an installed app is given to.

    The director's install route, with `positions` and nothing else. No
    coordinate and no digest travel, so nothing is fetched and the entry's
    pinned build stays as it is: on an app the tenant has, this changes who
    has it. It answers `updated` with a commit, or `already_installed` when
    the entry already said so.

    The same request for an app the tenant does NOT have would install it,
    because that is what the route is. The screen offers this only for an app
    git declares; whether the person may is the director's (can_install_app,
    and can_grant to give it to a position).
    """
    return await director.forward(
        settings,
        "POST",
        f"/v1/tenants/{settings.tenant_id}/apps/{_name(profile)}",
        bearer_of(credentials),
        json_body={"positions": body.positions},
    )


@router.delete("/{profile}")
async def uninstall(
    profile: str,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """Take one app out of this console's tenant. A commit: the app and its
    sign-in client go; its files, database, object storage, stored credentials
    and the roles people hold on it are kept, and a later install finds them again."""
    return await director.forward(
        settings,
        "DELETE",
        f"/v1/tenants/{settings.tenant_id}/apps/{_name(profile)}",
        bearer_of(credentials),
    )


class PurgeBody(BaseModel):
    profile: str


@router.post("/purge")
async def purge(
    body: PurgeBody,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    _user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """Destroy what an uninstalled app left behind: its files, its database,
    its object storage, its stored credentials and the roles people still hold on it. An
    action, not a commit, and not undone.

    One request, answered when the purge is over. The cluster refuses it,
    having destroyed nothing, while the tenant still has the app, while the
    app is still being taken down or while another purge of it runs (409). A
    purge that began and did not finish is a 500 that names the step that
    failed, what was already destroyed and what was not attempted; asking
    again is safe. Every answer arrives as it is.
    """
    return await director.forward(
        settings,
        "POST",
        f"/v1/tenants/{settings.tenant_id}/actions/purge-app",
        bearer_of(credentials),
        json_body={"profile": _name(body.profile)},
        timeout=_PURGE_TIMEOUT,
    )
