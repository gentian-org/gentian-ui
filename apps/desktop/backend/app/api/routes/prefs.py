import asyncio
import ipaddress
import socket

import tldextract

from fastapi import APIRouter, Depends, HTTPException, Request, UploadFile, status
from fastapi.responses import Response
from fastapi.security import HTTPAuthorizationCredentials

from app.api.routes.tiles import _bearer, _catalog
from app.core.auth import get_current_user
from app.core.config import Settings, get_settings
from app.core.rights import user_is_platform_admin, user_is_tenant_admin
from app.core.tenant import resolve_user_context
from app.services.shell_prefs_store import (
    ALLOWED_BACKGROUND_MIMES,
    background_version,
    clear_background,
    get_background,
    get_summary,
    set_background,
)

router = APIRouter(prefix="/prefs", tags=["prefs"])


@router.get("/")
def get_prefs(user: dict = Depends(get_current_user), settings: Settings = Depends(get_settings)) -> dict:
    tenant = resolve_user_context(user, settings)
    user_sub = str(user.get("sub") or "anonymous")
    summary = get_summary(user_sub, tenant)
    return {
        "base": None,
        "theme": None,
        "hasBackground": summary.has_background,
        # Versioned by the image's bytes: the address changes when the image
        # does, so a browser may keep what it names for good.
        #
        # The person's own, else the tenant's (app/api/routes/tenant_background.py),
        # else none, which the desktop draws as its default. hasBackground
        # says only whether the person chose one: it is what "restore" removes.
        "backgroundUrl": (
            f"{settings.api_v1_str}/prefs/background?v={summary.background_version}"
            if summary.has_background
            else f"{settings.api_v1_str}/tenant-background?v={summary.tenant_background_version}"
            if summary.tenant_background_version
            else None
        ),
        "customPrefs": summary.prefs_json,
        # The tenant's own language (AD-15). Beside the preferences rather
        # than inside them, because it is not this person's choice: it is what
        # they get until they make one, or until a settings template makes one
        # for them. A template carries language in customPrefs like any other
        # preference, so applying one wins over this by simply being present.
        "tenantLanguage": settings.default_language or None,
    }


@router.put("/", status_code=status.HTTP_204_NO_CONTENT)
def update_custom_prefs(
    data: dict,
    user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> None:
    tenant = resolve_user_context(user, settings)
    user_sub = str(user.get("sub") or "anonymous")
    from app.db.tenant_engine import get_tenant_db_session
    from app.models.user_shell_prefs import UserShellPrefsRow
    with get_tenant_db_session(tenant) as session:
        row = session.get(UserShellPrefsRow, {"user_sub": user_sub, "tenant": tenant})
        if row is None:
            row = UserShellPrefsRow(user_sub=user_sub, tenant=tenant)
            session.add(row)
        row.prefs_json = data



# How long a browser keeps a background asked for under the address of its
# current version: the address changes when the image does.
VERSIONED_BACKGROUND_MAX_AGE = 31536000


@router.get("/background")
def get_prefs_background(
    request: Request,
    v: str | None = None,
    user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """This person's background.

    Asked for under its current version (`?v=`, as `GET /prefs/` names it) it
    is kept by the browser for good. Under any other address -- none, or a
    version the image has moved on from -- the browser asks again each time,
    and is answered 304 while it still holds the current image.
    """
    tenant = resolve_user_context(user, settings)
    user_sub = str(user.get("sub") or "anonymous")
    stored = get_background(user_sub, tenant)
    if stored is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No custom background")
    data, mime = stored
    return background_response(request, v, data, mime)


def background_response(request: Request, v: str | None, data: bytes, mime: str) -> Response:
    """A background, with what tells a browser how long to keep it: for good
    under the address of its current version, and otherwise only until it has
    asked whether the image it holds is still the current one."""
    version = background_version(data)
    etag = f'"{version}"'
    headers = {
        "Cache-Control": (
            f"private, max-age={VERSIONED_BACKGROUND_MAX_AGE}, immutable"
            if v == version
            else "private, no-cache"
        ),
        "ETag": etag,
        "X-Content-Type-Options": "nosniff",
    }
    held = [tag.strip().removeprefix("W/") for tag in request.headers.get("if-none-match", "").split(",")]
    if etag in held:
        return Response(status_code=status.HTTP_304_NOT_MODIFIED, headers=headers)
    return Response(content=data, media_type=mime, headers=headers)


@router.put("/background", status_code=status.HTTP_204_NO_CONTENT)
async def upload_prefs_background(
    file: UploadFile,
    user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> None:
    tenant = resolve_user_context(user, settings)
    user_sub = str(user.get("sub") or "anonymous")
    mime = (file.content_type or "").split(";", 1)[0].strip().lower()
    if mime not in ALLOWED_BACKGROUND_MIMES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Upload a JPEG, PNG, WebP, or GIF image",
        )
    data = await file.read()
    try:
        set_background(user_sub, tenant, data, mime)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.delete("/background", status_code=status.HTTP_204_NO_CONTENT)
def delete_prefs_background(
    user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> None:
    tenant = resolve_user_context(user, settings)
    user_sub = str(user.get("sub") or "anonymous")
    clear_background(user_sub, tenant)


from pydantic import BaseModel
import uuid
from urllib.parse import urlparse

class CreateTemplateRequest(BaseModel):
    name: str
    source_user_sub: str

class ApplyTemplateRequest(BaseModel):
    target_user_sub: str

def require_admin(user: dict, settings: Settings) -> None:
    if settings.auth_disabled:
        return
    if user_is_platform_admin(user) or user_is_tenant_admin(user):
        return
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Settings templates require workspace or platform administrator privileges",
    )

@router.get("/templates")
def list_templates(
    user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> list:
    require_admin(user, settings)
    tenant = resolve_user_context(user, settings)
    from app.db.tenant_engine import get_tenant_db_session
    from app.models.user_shell_prefs import ShellPrefsTemplateRow
    with get_tenant_db_session(tenant) as session:
        rows = session.query(ShellPrefsTemplateRow).filter(ShellPrefsTemplateRow.tenant == tenant).all()
        return [
            {
                "id": r.id,
                "name": r.name,
                "hasBackground": r.background is not None,
                "prefs_json": r.prefs_json or {},
            }
            for r in rows
        ]

@router.post("/templates", status_code=status.HTTP_201_CREATED)
def create_template(
    body: CreateTemplateRequest,
    user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> dict:
    require_admin(user, settings)
    tenant = resolve_user_context(user, settings)
    from app.db.tenant_engine import get_tenant_db_session
    from app.models.user_shell_prefs import UserShellPrefsRow, ShellPrefsTemplateRow
    with get_tenant_db_session(tenant) as session:
        source = session.get(UserShellPrefsRow, {"user_sub": body.source_user_sub, "tenant": tenant})
        bg_data = source.background if source else None
        bg_mime = source.background_mime if source else None
        prefs = source.prefs_json if source else None

        template_id = str(uuid.uuid4())
        template = ShellPrefsTemplateRow(
            id=template_id,
            tenant=tenant,
            name=body.name,
            background=bg_data,
            background_mime=bg_mime,
            prefs_json=prefs,
        )
        session.add(template)
        session.commit()
        return {
            "id": template_id,
            "name": template.name,
            "hasBackground": template.background is not None,
            "prefs_json": template.prefs_json or {},
        }

@router.delete("/templates/{template_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_template(
    template_id: str,
    user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> None:
    require_admin(user, settings)
    tenant = resolve_user_context(user, settings)
    from app.db.tenant_engine import get_tenant_db_session
    from app.models.user_shell_prefs import ShellPrefsTemplateRow
    with get_tenant_db_session(tenant) as session:
        row = session.get(ShellPrefsTemplateRow, {"id": template_id, "tenant": tenant})
        if row:
            session.delete(row)
            session.commit()

@router.post("/templates/{template_id}/apply", status_code=status.HTTP_204_NO_CONTENT)
def apply_template(
    template_id: str,
    body: ApplyTemplateRequest,
    user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> None:
    require_admin(user, settings)
    tenant = resolve_user_context(user, settings)
    from app.db.tenant_engine import get_tenant_db_session
    from app.models.user_shell_prefs import UserShellPrefsRow, ShellPrefsTemplateRow
    with get_tenant_db_session(tenant) as session:
        template = session.get(ShellPrefsTemplateRow, {"id": template_id, "tenant": tenant})
        if not template:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Template not found")
        
        target = session.get(UserShellPrefsRow, {"user_sub": body.target_user_sub, "tenant": tenant})
        if target is None:
            target = UserShellPrefsRow(user_sub=body.target_user_sub, tenant=tenant)
            session.add(target)
        target.background = template.background
        target.background_mime = template.background_mime
        target.prefs_json = template.prefs_json
        session.commit()


import httpx

# The public suffix list as the package ships it: never fetched at run time.
_SITES = tldextract.TLDExtract(suffix_list_urls=(), cache_dir=None)


def _site(host: str) -> str:
    """The site a host belongs to, as a browser's SameSite rule sees it: its
    registrable domain. A suffix the list does not know takes the list's
    default rule, as browsers do: the last label is the suffix (dev.local is
    the site of desktop.dev.local). An address, or a single label, is its own
    site."""
    host = host.lower().rstrip(".")
    try:
        ipaddress.ip_address(host.strip("[]"))
        return host
    except ValueError:
        pass
    known = _SITES(host).top_domain_under_public_suffix
    if known:
        return known
    return ".".join(host.split(".")[-2:])


def _sets_same_site_cookie(resp: httpx.Response) -> bool:
    """Whether the answer sets a cookie a browser keeps out of a frame on
    another site: one with SameSite Lax or Strict, or with none, which
    browsers take as Lax."""
    for cookie in resp.headers.get_list("set-cookie"):
        same_site = ""
        for attr in cookie.split(";")[1:]:
            name, _, value = attr.strip().partition("=")
            if name.strip().lower() == "samesite":
                same_site = value.strip().lower()
        if same_site != "none":
            return True
    return False


def _frame_ancestors_allows(csp: str, parent_origin: str) -> bool:
    """Whether frame-ancestors in `csp` permits a page served from `parent_origin`.

    The directive is an allow-LIST, so the question is whether our origin is on
    it — not whether any particular token appears in it. Testing for the presence
    of "self" answered False for
        frame-ancestors 'self' https://portal.example https://tenant.example
    which names the portal explicitly two tokens later: every app that permits
    the portal alongside itself was reported unembeddable, and the shell fell
    back to opening a browser tab.
    """
    directive = ""
    for part in csp.split(";"):
        part = part.strip()
        if part.lower().startswith("frame-ancestors"):
            directive = part
            break
    if not directive:
        return True

    sources = directive.split()[1:]
    if not sources or any(s == "'none'" for s in sources):
        return False
    if any(s == "*" for s in sources):
        return True
    if not parent_origin:
        # Without knowing where the shell is served from, only a wildcard can be
        # judged. Assume embeddable and let the browser decide rather than
        # opening a tab the user did not ask for.
        return True

    parsed = urlparse(parent_origin)
    host, scheme = parsed.hostname or "", parsed.scheme or "https"
    for src in sources:
        src = src.strip("'")
        if src in {"self"}:
            continue  # same-origin only; the shell is a different origin
        src_parsed = urlparse(src if "//" in src else f"//{src}")
        src_host = src_parsed.hostname or src
        if src_parsed.scheme and src_parsed.scheme != scheme:
            continue
        if src_host == host:
            return True
        if src_host.startswith("*.") and host.endswith(src_host[1:]):
            return True
    return False


_MAX_HOPS = 5


async def _is_public(host: str) -> bool:
    """Whether every address `host` resolves to is on the public internet."""
    try:
        answers = await asyncio.get_running_loop().getaddrinfo(host, 443, type=socket.SOCK_STREAM)
    except OSError:
        return False
    return bool(answers) and all(ipaddress.ip_address(a[4][0]).is_global for a in answers)


async def _answer_of(
    client: httpx.AsyncClient, url: str, known_hosts: set[str]
) -> tuple[httpx.Response | None, bool]:
    """What `url` answers at the end of its redirects, or None where one of
    them leaves https, or leaves the hosts the platform names for an address
    that is not public. Those hosts are exempt because inside a cluster they
    resolve to the edge's private address. With it, whether an answer on the
    tile's own host set a cookie a frame on another site does not keep
    (_sets_same_site_cookie): the session an app behind a sign-in needs."""
    own_host = httpx.URL(url).host
    session = False
    for _ in range(_MAX_HOPS):
        parsed = httpx.URL(url)
        if parsed.scheme != "https":
            return None, session
        if parsed.host not in known_hosts and not await _is_public(parsed.host):
            return None, session
        resp = await client.head(url, timeout=2.0)
        if resp.status_code in {404, 405}:
            resp = await client.get(url, timeout=2.0)
        if parsed.host == own_host and _sets_same_site_cookie(resp):
            session = True
        if resp.next_request is None:
            return resp, session
        url = str(resp.next_request.url)
    return None, session


@router.get("/check-iframe")
async def check_iframe_embeddable(
    url: str,
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    user: dict = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> dict:
    """Whether a tile's page can be framed. Only of a host this person's
    tiles name, and asked at the address the tile names: nothing the caller
    wrote is fetched. False only where the page refuses framing; null where
    the check could not tell, which leaves it to the browser.

    Also False where the page keeps its session in a cookie a frame on
    another site does not keep, and the tile is on another site than the
    desktop: the frame would be sent to sign in again and again, though the
    page's frame policy names the desktop."""
    tiles = await _catalog(credentials.credentials if credentials else None, settings)
    if tiles is None:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "The tile catalog is unavailable")
    tile_urls = {
        urlparse(u).hostname: u for t in tiles if (u := str(t.get("url") or ""))
    }
    target = urlparse(url)
    tile_url = tile_urls.get(target.hostname)
    if target.scheme != "https" or tile_url is None:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Not the address of a tile")
    known_hosts = {h for h in tile_urls if h} | {settings.idp_public_host}
    try:
        headers = {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
        }
        # The origin the shell is served from, which is what frame-ancestors
        # is asked about and what a cookie's site is compared with.
        parent = request.headers.get("origin") or ""
        if not parent:
            referer = request.headers.get("referer") or ""
            if referer:
                r = urlparse(referer)
                if r.scheme and r.hostname:
                    parent = f"{r.scheme}://{r.netloc}"
        parent_host = urlparse(parent).hostname or ""
        async with httpx.AsyncClient(headers=headers) as client:
            resp, session = await _answer_of(client, tile_url, known_hosts)
            if session and parent_host and _site(parent_host) != _site(target.hostname or ""):
                return {"embeddable": False}
            if resp is None or resp.status_code in {401, 403}:
                return {"embeddable": None}

            resp_headers = resp.headers
            x_frame = resp_headers.get("x-frame-options", "").lower()
            csp = resp_headers.get("content-security-policy", "").lower()
            if "deny" in x_frame or "sameorigin" in x_frame:
                return {"embeddable": False}
            if not _frame_ancestors_allows(csp, parent):
                return {"embeddable": False}
            return {"embeddable": True}
    except (httpx.HTTPError, httpx.InvalidURL):
        return {"embeddable": None}
