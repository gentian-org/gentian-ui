# SPDX-License-Identifier: Apache-2.0
"""A sign-up workspace's own options: read from the director and written
there, as the administrator, for this console's tenant."""

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.routes import sign_up
from app.core import director
from app.core.config import Settings, get_settings

_person = {"Authorization": "Bearer admin-token"}


def _client() -> TestClient:
    app = FastAPI()
    app.include_router(sign_up.router, prefix="/api/v1")
    settings = Settings(
        AUTH_DISABLED="true",
        KERNEL_DOMAIN="desk.gentian.org",
        TENANT_ID="acme",
        DIRECTOR_URL="http://director.test:8080",
    )
    app.dependency_overrides[get_settings] = lambda: settings
    return TestClient(app)


@pytest.fixture
def upstream(monkeypatch):
    """The director, as this console is answered by it."""
    state: dict = {"seen": [], "status": 200, "body": {}}

    class FakeClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def request(self, method, url, params=None, json=None, headers=None):
            state["seen"].append(
                {
                    "method": method,
                    "url": url,
                    "json": json,
                    "auth": (headers or {}).get("Authorization"),
                }
            )
            return httpx.Response(
                state["status"], json=state["body"], request=httpx.Request(method, url)
            )

    monkeypatch.setattr(director.httpx, "AsyncClient", FakeClient)
    return state


def test_the_options_are_the_directors_answer_for_this_tenant_untouched(upstream):
    upstream["body"] = {"tenant": "acme", "enabled": True, "admission": "capped", "seats": 50}
    answer = _client().get("/api/v1/admin/sign-up", headers=_person)
    assert answer.status_code == 200
    assert answer.json() == upstream["body"]
    seen = upstream["seen"][0]
    assert (seen["method"], seen["url"]) == (
        "GET",
        "http://director.test:8080/v1/tenants/acme/sign-up",
    )
    assert seen["auth"] == "Bearer admin-token"


def test_the_workspaces_options_go_to_the_director_as_the_caller(upstream):
    upstream["status"], upstream["body"] = 202, {"status": "updated", "commit": "abc"}
    body = {
        "admission": "approval",
        "approval": {"notify": ["ops@example.org"]},
        "texts": {"pending": {"en": "Wait", "de": "Warten"}, "approved": {"subject": {"en": "In"}}},
        "consents": [{"id": "terms", "version": "2026-12", "text": {"en": "I agree."}}],
        "expiry": {"at": "03:00"},
        "passwordByLink": True,
    }
    answer = _client().put("/api/v1/admin/sign-up?tenant=beta", headers=_person, json=body)
    assert answer.status_code == 202
    seen = upstream["seen"][0]
    assert (seen["method"], seen["url"]) == (
        "PUT",
        "http://director.test:8080/v1/tenants/beta/sign-up",
    )
    assert seen["auth"] == "Bearer admin-token"
    assert seen["json"] == {
        "admission": "approval",
        "seats": 0,
        "approval": {"notify": ["ops@example.org"]},
        "texts": {"pending": {"en": "Wait", "de": "Warten"}, "approved": {"subject": {"en": "In"}}},
        "consents": [{"id": "terms", "version": "2026-12", "text": {"en": "I agree."}}],
        "expiry": {"at": "03:00"},
        "passwordByLink": True,
        "home": "",
    }


@pytest.mark.parametrize("status", [403, 404, 422, 503])
def test_the_directors_refusal_is_the_answer(upstream, status):
    upstream["status"], upstream["body"] = status, {"error": "no"}
    client = _client()
    assert client.get("/api/v1/admin/sign-up", headers=_person).status_code == status
    answer = client.put("/api/v1/admin/sign-up", headers=_person, json={"admission": "open"})
    assert answer.status_code == status
    assert answer.json() == {"error": "no"}


@pytest.mark.parametrize(
    "body",
    [
        {"enabled": True},
        {"positions": ["user"]},
        {"notify": {"component": "leads"}},
        {"seats": "50"},
        {"texts": {"queued": {"en": 7}}},
    ],
)
def test_what_is_not_the_workspaces_own_is_refused_before_the_director_is_asked(upstream, body):
    answer = _client().put("/api/v1/admin/sign-up", headers=_person, json=body)
    assert answer.status_code == 422
    assert upstream["seen"] == []
