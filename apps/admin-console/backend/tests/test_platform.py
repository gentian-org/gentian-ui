"""Three reads relayed from the usher, and the writes, which are the director's."""

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.routes import admin, platform
from app.core import director
from app.core.config import Settings, get_settings


def _app(settings: Settings) -> FastAPI:
    app = FastAPI()
    app.include_router(platform.router, prefix="/api/v1")
    app.include_router(admin.router, prefix="/api/v1")
    app.dependency_overrides[get_settings] = lambda: settings
    return app


def _settings() -> Settings:
    return Settings(
        AUTH_DISABLED="true",
        KERNEL_DOMAIN="desk.gentian.org",
        TENANT_ID="platform",
        DIRECTOR_URL="http://director.test:8080",
        USHER_URL="http://usher.test:8090",
        GENTIAN_CLUSTER_ID="demo",
    )


def _fake_client(monkeypatch, body, seen: dict, status: int = 200):
    class FakeClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def request(self, method, url, params=None, json=None, headers=None):
            seen["method"], seen["url"] = method, url
            seen["json"] = json
            return httpx.Response(status, json=body, request=httpx.Request(method, url))

    monkeypatch.setattr(director.httpx, "AsyncClient", FakeClient)


def test_integrations_are_asked_of_the_tenant(monkeypatch):
    seen: dict = {}
    _fake_client(
        monkeypatch,
        {
            "bindings": [{"name": "notes-files", "contract": "files"}],
            "grants": [],
            "summary": {"bindingCount": 1, "grantCount": 0, "grantReadyCount": 0},
            "effectiveAccess": [{"contract": "files", "ungranted": ["write"]}],
        },
        seen,
    )
    r = TestClient(_app(_settings())).get(
        "/api/v1/admin/integrations", headers={"Authorization": "Bearer t"}
    )
    assert r.status_code == 200
    # The join the screen cares about survives the relay untouched.
    assert r.json()["effectiveAccess"][0]["ungranted"] == ["write"]
    assert seen["url"] == "http://usher.test:8090/v1/tenants/platform/integrations"


def _two_services(monkeypatch, answers: dict, seen: list):
    """A fake that answers by host, for a route that asks two services."""

    class FakeClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def request(self, method, url, params=None, json=None, headers=None):
            seen.append((method, url))
            host = "usher" if url.startswith("http://usher.test") else "director"
            status, body = answers[host]
            return httpx.Response(status, json=body, request=httpx.Request(method, url))

    monkeypatch.setattr(director.httpx, "AsyncClient", FakeClient)


def test_customization_is_asked_of_the_usher(monkeypatch):
    seen: dict = {}
    _fake_client(monkeypatch, {"totalRecords": 0, "carriedDeltas": 0, "byRung": {}}, seen)
    r = TestClient(_app(_settings())).get(
        "/api/v1/admin/platform/customization-debt", headers={"Authorization": "Bearer t"}
    )
    assert r.status_code == 200
    assert seen["url"] == "http://usher.test:8090/v1/clusters/demo/customizations"


def test_platform_security_is_the_clusters_view_with_the_declared_allowlist(monkeypatch):
    """The screen edits the allowlist, so the list it starts from is the one
    git declares -- the director's -- and not the one that last synced. What
    the catalog asks for is the cluster's view, the usher's."""
    synced = [{"profile": "old", "policy": "p", "scope": "s"}]
    declared = [
        {"profile": "old", "policy": "p", "scope": "s"},
        {"profile": "new", "policy": "p", "scope": "s"},
    ]
    requests = [
        {"name": "new", "displayName": "New", "macWaivers": [{"policy": "p", "scope": "s"}]}
    ]
    seen: list = []
    _two_services(
        monkeypatch,
        {
            "usher": (200, {"allowedMacWaivers": synced, "catalogueRequests": requests}),
            "director": (200, {"allowedMacWaivers": declared}),
        },
        seen,
    )
    r = TestClient(_app(_settings())).get(
        "/api/v1/admin/platform/security-policy", headers={"Authorization": "Bearer t"}
    )
    assert r.status_code == 200
    assert r.json() == {"allowedMacWaivers": declared, "catalogueRequests": requests}
    assert seen == [
        ("GET", "http://usher.test:8090/v1/clusters/demo/platform-security"),
        ("GET", "http://director.test:8080/v1/clusters/demo/platform-security"),
    ]


@pytest.mark.parametrize(
    "answers",
    [
        {"usher": (403, {"error": "forbidden"}), "director": (200, {"allowedMacWaivers": []})},
        {
            "usher": (200, {"allowedMacWaivers": [], "catalogueRequests": []}),
            "director": (403, {"error": "forbidden", "request_id": "r1"}),
        },
    ],
)
def test_platform_security_is_refused_when_either_service_refuses(monkeypatch, answers):
    """Half an answer would be an allowlist to edit that nobody declared, or
    approvals with nothing asking for them."""
    _two_services(monkeypatch, answers, [])
    r = TestClient(_app(_settings())).get(
        "/api/v1/admin/platform/security-policy", headers={"Authorization": "Bearer t"}
    )
    assert r.status_code == 403
    assert r.json()["error"] == "forbidden"


@pytest.mark.parametrize(
    "path",
    [
        "/api/v1/admin/integrations",
        "/api/v1/admin/platform/security-policy",
        "/api/v1/admin/platform/customization-debt",
    ],
)
def test_without_an_usher_the_reads_say_so_and_ask_nobody(monkeypatch, path):
    """The director is not a fallback: it answers 404 on these, and a console
    that asked it anyway would show an empty cluster."""
    seen: dict = {}
    _fake_client(monkeypatch, {}, seen)
    settings = Settings(
        AUTH_DISABLED="true",
        TENANT_ID="platform",
        DIRECTOR_URL="http://director.test:8080",
        GENTIAN_CLUSTER_ID="demo",
    )
    r = TestClient(_app(settings)).get(path, headers={"Authorization": "Bearer t"})
    assert r.status_code == 503
    assert "USHER_URL" in r.json()["detail"]
    assert not seen


@pytest.mark.parametrize(
    "body", [{"error": "the operator's API did not answer"}, {"detail": "no such tenant"}]
)
def test_the_ushers_error_reaches_the_screen_in_either_shape(monkeypatch, body):
    """The usher writes {"error": ...} and passes the operator's own errors
    through as they came, which may be {"detail": ...}. Neither is rewritten."""
    _fake_client(monkeypatch, body, {}, status=502)
    r = TestClient(_app(_settings())).get(
        "/api/v1/admin/integrations", headers={"Authorization": "Bearer t"}
    )
    assert r.status_code == 502
    assert r.json() == body


def test_withdrawing_a_grant_is_the_directors_delete(monkeypatch):
    """Withdrawing the last integration an app was granted removes its grant
    at the director, which commits that too."""
    seen: dict = {}
    _fake_client(monkeypatch, {"status": "removed", "commit": "d4e5f6a"}, seen, status=202)
    r = TestClient(_app(_settings())).delete(
        "/api/v1/admin/grants/notes", headers={"Authorization": "Bearer t"}
    )
    assert r.status_code == 202
    assert seen["method"] == "DELETE"
    assert seen["url"] == "http://director.test:8080/v1/tenants/platform/grants/notes"


@pytest.mark.parametrize("status", [403, 502])
def test_a_refusal_is_passed_through_unchanged(monkeypatch, status):
    _fake_client(monkeypatch, {"error": "refused"}, {}, status=status)
    r = TestClient(_app(_settings())).get(
        "/api/v1/admin/integrations", headers={"Authorization": "Bearer t"}
    )
    assert r.status_code == status


def test_both_writes_are_commits(monkeypatch):
    """A grant and the waiver allowlist are both declared state, so both
    answer a commit rather than a save."""
    seen: dict = {}
    _fake_client(monkeypatch, {"status": "updated", "commit": "a1b2c3d"}, seen, status=202)
    client = TestClient(_app(_settings()))

    r = client.put(
        "/api/v1/admin/grants/notes",
        json={"consume": [{"contract": "files", "granted": ["read"]}]},
        headers={"Authorization": "Bearer t"},
    )
    assert r.status_code == 202
    assert r.json()["commit"] == "a1b2c3d"
    assert seen["url"] == "http://director.test:8080/v1/tenants/platform/grants/notes"

    r = client.put(
        "/api/v1/admin/platform/security-policy",
        json={"allowedMacWaivers": []},
        headers={"Authorization": "Bearer t"},
    )
    assert r.status_code == 202
    assert seen["url"] == "http://director.test:8080/v1/clusters/demo/platform-security/waivers"


def test_a_refused_waiver_change_is_the_models_answer(monkeypatch):
    """The waiver allowlist is the security officer's (`can_approve`), so an
    ordinary platform administrator is refused. That is correct, and the
    screen shows the refusal rather than pretending the change landed."""
    _fake_client(monkeypatch, {"error": "forbidden"}, {}, status=403)
    r = TestClient(_app(_settings())).put(
        "/api/v1/admin/platform/security-policy",
        json={"allowedMacWaivers": [{"profile": "p", "policy": "q", "scope": "r"}]},
        headers={"Authorization": "Bearer t"},
    )
    assert r.status_code == 403


def test_no_token_is_refused_before_anything_is_forwarded():
    assert TestClient(_app(_settings())).get("/api/v1/admin/integrations").status_code == 401


def test_the_authorization_view_asks_the_right_scope(monkeypatch):
    """Who holds what, read-only, at two scopes.

    A tenant's bindings are the tenant's and are read under `can_view`; the
    cluster's are read under `can_audit`. The console does not decide either —
    it asks the right object and relays the director's answer, refusals
    included.
    """
    seen: dict = {}
    view = {
        "object": "tenant:platform",
        "bindings": [
            {
                "relation": "admin",
                "groups": ["gentian:tenant:platform:admins"],
                "grants": ["can_view"],
            }
        ],
        "unheld": 0,
    }
    _fake_client(monkeypatch, view, seen)
    client = TestClient(_app(_settings()))

    r = client.get("/api/v1/admin/authorization", headers={"Authorization": "Bearer t"})
    assert r.status_code == 200
    assert seen["url"] == "http://usher.test:8090/v1/tenants/platform/authorization"
    # The grants survive the relay: without them a reader sees "admin" and has
    # to go and read the model to learn what it means.
    assert r.json()["bindings"][0]["grants"] == ["can_view"]

    r = client.get(
        "/api/v1/admin/authorization?scope=cluster", headers={"Authorization": "Bearer t"}
    )
    assert r.status_code == 200
    assert seen["url"] == "http://usher.test:8090/v1/clusters/demo/authorization"


def test_a_refusal_of_the_cluster_scope_is_relayed_not_hidden(monkeypatch):
    """A tenant administrator holds no `can_audit`, and the director says so.

    The console must pass that through rather than show an empty table: "you
    may not read this" and "nobody holds anything" are different answers.
    """
    seen: dict = {}
    _fake_client(monkeypatch, {"detail": "forbidden"}, seen, status=403)
    r = TestClient(_app(_settings())).get(
        "/api/v1/admin/authorization?scope=cluster", headers={"Authorization": "Bearer t"}
    )
    assert r.status_code == 403


def test_the_cluster_scope_needs_a_cluster_id(monkeypatch):
    """No cluster id configured means no object to ask about, which is this
    console's own gap and is said as one rather than asked of the director."""
    seen: dict = {}
    _fake_client(monkeypatch, {}, seen)
    settings = Settings(
        AUTH_DISABLED="true",
        KERNEL_DOMAIN="desk.gentian.org",
        TENANT_ID="platform",
        DIRECTOR_URL="http://director.test:8080",
        USHER_URL="http://usher.test:8090",
    )
    r = TestClient(_app(settings)).get(
        "/api/v1/admin/authorization?scope=cluster", headers={"Authorization": "Bearer t"}
    )
    assert r.status_code == 501
    assert "GENTIAN_CLUSTER_ID" in r.json()["detail"]


def _usher(monkeypatch, status: int, body, seen: dict):
    """A fake usher that records the whole request, the bearer included."""

    class FakeClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def request(self, method, url, params=None, json=None, headers=None):
            seen["method"], seen["url"] = method, url
            seen["auth"] = (headers or {}).get("Authorization")
            return httpx.Response(status, json=body, request=httpx.Request(method, url))

    monkeypatch.setattr(director.httpx, "AsyncClient", FakeClient)


def test_the_usage_statistics_is_asked_of_the_usher_as_the_caller(monkeypatch):
    """The cluster is this console's own, the token is the person's, and the
    report comes back as the usher gave it: the body is the bytes that were
    signed, so nothing here may re-render it."""
    sent = '{"version":1,"sequence":12,"tenants":[{"url":"https://acme.example","users":40}]}'
    answer = {
        "enabled": True,
        "url": "https://license.example/v1/reports",
        "attempt": {"at": "2026-03-04T05:06:07Z", "outcome": "accepted", "httpStatus": 202},
        "report": {"sequence": 12, "body": sent, "signature": "ed25519=abc", "keyId": "0123"},
    }
    seen: dict = {}
    _usher(monkeypatch, 200, answer, seen)
    r = TestClient(_app(_settings())).get(
        "/api/v1/admin/platform/usage-statistics?cluster=other",
        headers={"Authorization": "Bearer person-token"},
    )
    assert r.status_code == 200
    assert seen["method"] == "GET"
    assert seen["url"] == "http://usher.test:8090/v1/clusters/demo/usage-statistics"
    assert seen["auth"] == "Bearer person-token"
    assert r.json() == answer
    assert r.json()["report"]["body"] == sent


def test_a_cluster_that_does_not_report_says_so(monkeypatch):
    _usher(monkeypatch, 200, {"enabled": False}, {})
    r = TestClient(_app(_settings())).get(
        "/api/v1/admin/platform/usage-statistics", headers={"Authorization": "Bearer t"}
    )
    assert r.status_code == 200
    assert r.json() == {"enabled": False}


@pytest.mark.parametrize("status", [403, 502])
def test_the_ushers_refusal_of_the_usage_statistics_comes_back_as_it_is(monkeypatch, status):
    """Who may read the report is the usher's decision, in the usher's words."""
    _usher(monkeypatch, status, {"error": "can_audit on cluster:demo is required"}, {})
    r = TestClient(_app(_settings())).get(
        "/api/v1/admin/platform/usage-statistics", headers={"Authorization": "Bearer t"}
    )
    assert r.status_code == status
    assert r.json() == {"error": "can_audit on cluster:demo is required"}


def test_the_usage_statistics_needs_a_token_before_anything_is_asked(monkeypatch):
    seen: dict = {}
    _usher(monkeypatch, 200, {"enabled": False}, seen)
    r = TestClient(_app(_settings())).get("/api/v1/admin/platform/usage-statistics")
    assert r.status_code == 401
    assert seen == {}


def test_the_access_page_reads_the_usher_and_relays_its_answer(monkeypatch):
    """What a person, a position or an app holds is the usher's answer, under
    `can_manage_users`. The console asks about the right tenant and passes the
    answer through, a refusal included."""
    client = TestClient(_app(_settings()))
    base = "http://usher.test:8090/v1/tenants"
    for path, upstream in [
        ("/api/v1/admin/access/people/u1", f"{base}/platform/access/people/u1"),
        ("/api/v1/admin/access/people/u1?tenant=acme", f"{base}/acme/access/people/u1"),
        (
            "/api/v1/admin/access/positions/sales-manager",
            f"{base}/platform/access/positions/sales-manager",
        ),
        (
            "/api/v1/admin/access/positions/sales-manager?tenant=acme",
            f"{base}/acme/access/positions/sales-manager",
        ),
        ("/api/v1/admin/access/apps/notes", f"{base}/platform/access/apps/notes"),
    ]:
        seen: dict = {}
        _fake_client(monkeypatch, {"tenant": "platform"}, seen)
        r = client.get(path, headers={"Authorization": "Bearer t"})
        assert r.status_code == 200, path
        assert r.json() == {"tenant": "platform"}
        assert (seen["method"], seen["url"]) == ("GET", upstream)

    seen = {}
    _fake_client(monkeypatch, {"error": "forbidden"}, seen, status=403)
    r = client.get("/api/v1/admin/access/people/u1", headers={"Authorization": "Bearer t"})
    assert r.status_code == 403


def test_a_persons_id_cannot_leave_its_path_segment(monkeypatch):
    seen: dict = {}
    _fake_client(monkeypatch, {}, seen)
    client = TestClient(_app(_settings()))
    client.get("/api/v1/admin/access/people/a%3Fb", headers={"Authorization": "Bearer t"})
    assert seen["url"] == "http://usher.test:8090/v1/tenants/platform/access/people/a%3Fb"


def test_a_positions_name_cannot_leave_its_path_segment(monkeypatch):
    seen: dict = {}
    _fake_client(monkeypatch, {}, seen)
    client = TestClient(_app(_settings()))
    client.get("/api/v1/admin/access/positions/a%3Fb", headers={"Authorization": "Bearer t"})
    assert seen["url"] == "http://usher.test:8090/v1/tenants/platform/access/positions/a%3Fb"


def test_positions_are_declared_at_the_director(monkeypatch):
    """What a position is, is the director's to commit. The console relays the
    fields a declaration has and nothing else a caller sends, and hands the
    director's answer back, a refusal included."""
    client = TestClient(_app(_settings()))
    base = "http://director.test:8080/v1/tenants"
    auth = {"Authorization": "Bearer t"}

    seen: dict = {}
    _fake_client(monkeypatch, {"shipped": ["user"], "positions": []}, seen)
    r = client.get("/api/v1/admin/positions", headers=auth)
    assert r.status_code == 200 and r.json()["shipped"] == ["user"]
    assert (seen["method"], seen["url"]) == ("GET", f"{base}/platform/positions")

    seen = {}
    _fake_client(monkeypatch, {"status": "committed"}, seen, status=202)
    r = client.put(
        "/api/v1/admin/positions/sales-manager?tenant=acme",
        json={
            "title": "Sales manager",
            "includes": ["user"],
            "roles": [{"app": "odoo-sales-ce", "role": "manager"}],
            "name": "another-name",
            "tenant": "other",
        },
        headers=auth,
    )
    assert r.status_code == 202
    assert (seen["method"], seen["url"]) == ("PUT", f"{base}/acme/positions/sales-manager")
    assert seen["json"] == {
        "title": "Sales manager",
        "includes": ["user"],
        "roles": [{"app": "odoo-sales-ce", "role": "manager"}],
    }

    seen = {}
    _fake_client(monkeypatch, {"error": "invalid position"}, seen, status=422)
    r = client.delete("/api/v1/admin/positions/sales-manager", headers=auth)
    assert r.status_code == 422
    assert (seen["method"], seen["url"]) == ("DELETE", f"{base}/platform/positions/sales-manager")

    seen = {}
    _fake_client(monkeypatch, {}, seen)
    client.put("/api/v1/admin/positions/a%3Fb", json={}, headers=auth)
    assert seen["url"] == f"{base}/platform/positions/a%3Fb"


def test_teams_are_declared_at_the_director(monkeypatch):
    """What a team is, is the director's to commit, as a position is. The
    console relays the fields a declaration has and nothing else, and hands
    the director's answer back, a refusal included."""
    client = TestClient(_app(_settings()))
    base = "http://director.test:8080/v1/tenants"
    auth = {"Authorization": "Bearer t"}

    seen: dict = {}
    _fake_client(monkeypatch, {"tenant": "platform", "teams": []}, seen)
    r = client.get("/api/v1/admin/teams", headers=auth)
    assert r.status_code == 200 and r.json()["teams"] == []
    assert (seen["method"], seen["url"]) == ("GET", f"{base}/platform/teams")

    seen = {}
    _fake_client(monkeypatch, {"status": "committed"}, seen, status=202)
    r = client.put(
        "/api/v1/admin/teams/crm?tenant=acme",
        json={
            "title": "CRM",
            "roles": [{"app": "odoo-sales-ce", "role": "user"}],
            "name": "another-name",
            "includes": ["tenant-administrator"],
        },
        headers=auth,
    )
    assert r.status_code == 202
    assert (seen["method"], seen["url"]) == ("PUT", f"{base}/acme/teams/crm")
    assert seen["json"] == {"title": "CRM", "roles": [{"app": "odoo-sales-ce", "role": "user"}]}

    seen = {}
    _fake_client(monkeypatch, {"error": "this tenant declares no such team"}, seen, status=404)
    r = client.delete("/api/v1/admin/teams/crm", headers=auth)
    assert r.status_code == 404
    assert (seen["method"], seen["url"]) == ("DELETE", f"{base}/platform/teams/crm")

    seen = {}
    _fake_client(monkeypatch, {}, seen)
    client.put("/api/v1/admin/teams/a%3Fb", json={}, headers=auth)
    assert seen["url"] == f"{base}/platform/teams/a%3Fb"
