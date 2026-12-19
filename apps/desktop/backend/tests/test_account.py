"""The account routes relay the caller's token to the registrar and keep the panel's shapes."""

import httpx
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.routes import account, devices
from app.core.auth import get_current_user
from app.core.config import Settings, get_settings


def _settings() -> Settings:
    return Settings(
        AUTH_DISABLED="false",
        OIDC_ISSUER="https://id.desk.gentian.org/realms/acme",
        KERNEL_DOMAIN="desk.gentian.org",
        REGISTRAR_URL="http://registrar.test:9445/",
        GENTIAN_TENANT="acme",
    )


def _client(settings: Settings) -> TestClient:
    app = FastAPI()
    app.include_router(account.router, prefix="/api/v1")
    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_current_user] = lambda: {"sub": "mia"}
    return TestClient(app)


def _fake(monkeypatch, respond):
    seen = []

    class FakeClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def request(self, method, url, headers=None, json=None):
            seen.append(
                {
                    "method": method,
                    "url": url,
                    "auth": (headers or {}).get("Authorization"),
                    "body": json,
                }
            )
            return respond(method, url)

    monkeypatch.setattr(devices.httpx, "AsyncClient", FakeClient)
    return seen


BASE = "http://registrar.test:9445/v1/tenants/acme"
AUTH = {"Authorization": "Bearer mia-token"}


def test_the_profile_is_read_from_the_registrar_with_the_callers_token(monkeypatch):
    seen = _fake(
        monkeypatch,
        lambda m, u: httpx.Response(
            200,
            json={
                "username": "mia",
                "email": "mia@acme.test",
                "firstName": "Mia",
                "lastName": "",
                "totpConfigured": False,
                "totpRequired": True,
            },
        ),
    )
    response = _client(_settings()).get("/api/v1/account/", headers=AUTH)
    assert response.status_code == 200
    assert response.json() == {
        "email": "mia@acme.test",
        "firstName": "Mia",
        "lastName": "",
        "username": "mia",
        "totpConfigured": False,
        "totpPending": True,
    }
    assert seen == [
        {"method": "GET", "url": f"{BASE}/account", "auth": "Bearer mia-token", "body": None}
    ]


def test_a_rename_sends_only_the_names(monkeypatch):
    seen = _fake(
        monkeypatch,
        lambda m, u: httpx.Response(200, json={"firstName": "Mia", "lastName": "Muster"}),
    )
    response = _client(_settings()).put(
        "/api/v1/account/profile", headers=AUTH, json={"lastName": "Muster", "email": "evil@x.test"}
    )
    assert response.status_code == 200
    assert seen[0]["url"] == f"{BASE}/actions/update-own-profile"
    assert seen[0]["body"] == {"lastName": "Muster"}


def test_a_refusal_comes_back_with_the_registrars_reason(monkeypatch):
    _fake(monkeypatch, lambda m, u: httpx.Response(403, json={"error": "refused: not here"}))
    response = _client(_settings()).get("/api/v1/account/", headers=AUTH)
    assert response.status_code == 403
    assert response.json()["detail"] == "refused: not here"


def test_sessions_keep_the_panels_shape(monkeypatch):
    _fake(
        monkeypatch,
        lambda m, u: httpx.Response(
            200,
            json={
                "sessions": [
                    {
                        "id": "s1",
                        "ipAddress": "10.0.0.1",
                        "started": "2026-11-19T10:00:00Z",
                        "lastAccess": "2026-11-19T10:05:00Z",
                        "clients": ["gentian-edge-acme"],
                        "current": True,
                    }
                ]
            },
        ),
    )
    response = _client(_settings()).get("/api/v1/account/sessions", headers=AUTH)
    assert response.status_code == 200
    assert response.json() == [
        {
            "id": "s1",
            "ipAddress": "10.0.0.1",
            "started": 1795082400000,
            "lastAccess": 1795082700000,
            "current": True,
            "clients": [{"clientName": "gentian-edge-acme"}],
        }
    ]


def test_ending_sessions_names_them_in_the_body(monkeypatch):
    seen = _fake(monkeypatch, lambda m, u: httpx.Response(204))
    client = _client(_settings())
    assert client.delete("/api/v1/account/sessions/s2", headers=AUTH).status_code == 204
    assert client.post("/api/v1/account/sessions/revoke-all", headers=AUTH).status_code == 204
    assert [(s["url"], s["body"]) for s in seen] == [
        (f"{BASE}/actions/end-own-session", {"id": "s2"}),
        (f"{BASE}/actions/end-own-other-sessions", None),
    ]


def test_there_is_no_password_route():
    response = _client(_settings()).post(
        "/api/v1/account/password", headers=AUTH, json={"currentPassword": "a", "newPassword": "b"}
    )
    assert response.status_code in (404, 405)


def test_a_leads_teams_are_relayed_with_their_token(monkeypatch):
    seen = _fake(
        monkeypatch,
        lambda method, url: httpx.Response(200, json={"leads": [{"name": "crm", "title": "CRM"}]}),
    )
    r = _client(_settings()).get("/api/v1/account/teams", headers=AUTH)
    assert r.status_code == 200 and r.json()["leads"] == [{"name": "crm", "title": "CRM"}]
    assert seen == [
        {"method": "GET", "url": f"{BASE}/account/teams", "auth": "Bearer mia-token", "body": None}
    ]


def test_a_leads_team_is_read_searched_and_changed_at_the_registrar(monkeypatch):
    seen = _fake(monkeypatch, lambda method, url: httpx.Response(200, json={"changed": True}))
    client = _client(_settings())
    client.get("/api/v1/account/teams/crm/members", headers=AUTH)
    client.get("/api/v1/account/teams/crm/candidates?search=ada lo", headers=AUTH)
    client.post(
        "/api/v1/account/teams/crm/members/add", json={"person": "u1", "lead": True}, headers=AUTH
    )
    client.post("/api/v1/account/teams/crm/members/remove", json={"person": "u1"}, headers=AUTH)
    assert [(s["method"], s["url"], s["body"]) for s in seen] == [
        ("GET", f"{BASE}/teams/crm/members", None),
        ("GET", f"{BASE}/teams/crm/candidates?search=ada+lo", None),
        # The person and nothing else: a lead names no lead.
        ("POST", f"{BASE}/teams/crm/actions/add-member", {"person": "u1"}),
        ("POST", f"{BASE}/teams/crm/actions/remove-member", {"person": "u1"}),
    ]
    assert all(s["auth"] == "Bearer mia-token" for s in seen)


def test_a_team_name_stays_in_its_path_segment_and_a_short_search_asks_nobody(monkeypatch):
    seen = _fake(monkeypatch, lambda method, url: httpx.Response(200, json={}))
    client = _client(_settings())
    client.get("/api/v1/account/teams/a%3Fb/members", headers=AUTH)
    assert seen[-1]["url"] == f"{BASE}/teams/a%3Fb/members"
    before = len(seen)
    assert (
        client.get("/api/v1/account/teams/crm/candidates?search=a", headers=AUTH).status_code == 422
    )
    assert len(seen) == before


def test_a_refusal_reaches_the_lead_as_it_came(monkeypatch):
    _fake(monkeypatch, lambda method, url: httpx.Response(403, json={"error": "forbidden"}))
    r = _client(_settings()).post(
        "/api/v1/account/teams/ops/members/add", json={"person": "u1"}, headers=AUTH
    )
    assert r.status_code == 403 and r.json()["error"] == "forbidden"
