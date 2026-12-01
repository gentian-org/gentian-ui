"""A removed person's rows go when the platform says so.

What is checked: the route answers only to a request signed with the
departures key (503 while there is none, 401 with no signature, a wrong one,
another key or a time outside five minutes, and before the body is looked
at), it takes the key from the mounted file, it removes the person's
settings, tile pictures and dismissals and nothing of the tenant or of anyone
else, and telling it twice is no error.
"""

import hashlib
import hmac
import json
import time

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.routes import departures
from app.core.config import Settings, get_settings
from app.db.tenant_engine import get_tenant_db_session
from app.models.admin_notification import AdminNotificationDismissalRow
from app.models.tenant_background import TenantBackgroundRow
from app.models.tile_image import PersonTileRow, TenantTileRow
from app.models.user_shell_prefs import ShellPrefsTemplateRow, UserShellPrefsRow

TENANT = "acme"
KEY = "6a1f0c3e9b2d4f5a6a1f0c3e9b2d4f5a6a1f0c3e9b2d4f5a6a1f0c3e9b2d4f5a"
URL = "/platform/v1/departures"
GONE = "8f1c"
STAYS = "77aa"


def _settings(**over) -> Settings:
    # Passed by alias: the environment conftest sets wins over field names.
    values = {
        "AUTH_DISABLED": "false",
        "OIDC_ISSUER": "https://id.desk.gentian.org/auth/realms/acme",
        "KERNEL_DOMAIN": "desk.gentian.org",
        "GENTIAN_TENANT": TENANT,
        "DEPARTURES_KEY": KEY,
    }
    values.update(over)
    return Settings(**values)


def _client(**over) -> TestClient:
    app = FastAPI()
    app.include_router(departures.router, prefix="/platform/v1")
    settings = _settings(**over)
    app.dependency_overrides[get_settings] = lambda: settings
    return TestClient(app)


def _body(sub: str = GONE) -> bytes:
    return json.dumps({"sub": sub}).encode()


def _signed(body: bytes, key: str = KEY, t: int | None = None) -> dict[str, str]:
    ts = str(int(time.time()) if t is None else t)
    sig = hmac.new(key.encode(), ts.encode() + b"." + body, hashlib.sha256).hexdigest()
    return {"X-Gentian-Signature": f"t={ts},sig={sig}", "Content-Type": "application/json"}


def _seed() -> None:
    with get_tenant_db_session(TENANT) as session:
        for sub in (GONE, STAYS):
            session.add(UserShellPrefsRow(user_sub=sub, tenant=TENANT, background=b"x", background_mime="image/png"))
            session.add(PersonTileRow(tenant=TENANT, user_sub=sub, tile_id="app:wiki", image=b"x", mime="image/png", updated_at=1))
            session.add(AdminNotificationDismissalRow(id=f"d-{sub}", notification_id="n-1", user_sub=sub, dismissed_at=1))
        session.add(ShellPrefsTemplateRow(id="t-1", tenant=TENANT, name="Default"))
        session.add(TenantTileRow(tenant=TENANT, app="wiki", image=b"x", updated_at=1))
        session.add(TenantBackgroundRow(tenant=TENANT, image=b"x", mime="image/png"))


def _subs(model) -> set[str]:
    with get_tenant_db_session(TENANT) as session:
        return {row.user_sub for row in session.query(model).all()}


def _count(model) -> int:
    with get_tenant_db_session(TENANT) as session:
        return session.query(model).count()


def test_the_app_serves_the_route_at_its_path():
    # The application as the test environment configures it: no key.
    from app.main import app

    body = _body()
    assert TestClient(app).post(URL, content=body, headers=_signed(body)).status_code == 503
    assert URL in app.openapi()["paths"]


def test_no_key_answers_503():
    body = _body()
    client = _client(DEPARTURES_KEY="")
    assert client.post(URL, content=body, headers=_signed(body)).status_code == 503


def test_the_key_is_read_from_the_mounted_file(tmp_path):
    key_file = tmp_path / "DEPARTURES_KEY"
    body = _body()
    client = _client(DEPARTURES_KEY="", DEPARTURES_KEY_FILE=str(key_file))
    # Not mounted yet: the Secret is written after the pod started.
    assert client.post(URL, content=body, headers=_signed(body)).status_code == 503
    key_file.write_text(KEY + "\n")
    assert client.post(URL, content=body, headers=_signed(body)).status_code == 204


def test_without_a_valid_signature_answers_401():
    client = _client()
    body = _body()
    now = int(time.time())
    for headers in (
        {},
        {"X-Gentian-Signature": ""},
        {"X-Gentian-Signature": "t=1,sig="},
        {"X-Gentian-Signature": f"t={now},sig=00"},
        _signed(body, key="another-key"),
        _signed(_body(STAYS)),  # signed over another body
        _signed(body, t=now - 301),
        _signed(body, t=now + 301),
    ):
        assert client.post(URL, content=body, headers=headers).status_code == 401
    # Asked before the body is looked at.
    assert client.post(URL, content=b"{not json").status_code == 401
    assert client.post(URL, content=b"{}", headers=_signed(b"{}")).status_code == 422


def test_auth_disabled_does_not_open_the_route():
    body = _body()
    client = _client(AUTH_DISABLED="true", ENVIRONMENT="local")
    assert client.post(URL, content=body).status_code == 401


def test_a_departed_persons_rows_go_and_nothing_else():
    _seed()
    client = _client()
    body = _body()
    assert client.post(URL, content=body, headers=_signed(body)).status_code == 204

    assert _subs(UserShellPrefsRow) == {STAYS}
    assert _subs(PersonTileRow) == {STAYS}
    assert _subs(AdminNotificationDismissalRow) == {STAYS}
    assert _count(ShellPrefsTemplateRow) == 1
    assert _count(TenantTileRow) == 1
    assert _count(TenantBackgroundRow) == 1

    # Told again: nothing more goes, and it is no error.
    assert client.post(URL, content=body, headers=_signed(body)).status_code == 204
    assert _subs(UserShellPrefsRow) == {STAYS}
