# SPDX-License-Identifier: Apache-2.0
"""The sign-ups that wait to come in: listed by the director, and approved or
refused there, as the administrator, for this console's tenant."""

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.routes import sign_ups
from app.core import director
from app.core.config import Settings, get_settings

_person = {"Authorization": "Bearer admin-token"}


def _client() -> TestClient:
    app = FastAPI()
    app.include_router(sign_ups.router, prefix="/api/v1")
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


def test_the_list_is_the_directors_answer_for_this_tenant_untouched(upstream):
    upstream["body"] = {
        "signUps": [
            {
                "address": "ann@example.org",
                "account": "ann",
                "state": "queued",
                "signedUpAt": "2026-11-30T18:02:00Z",
                "place": 3,
                "seatAt": "2026-12-02T02:00:00Z",
            }
        ]
    }
    answer = _client().get("/api/v1/admin/sign-ups", headers=_person)
    assert answer.status_code == 200
    assert answer.json() == upstream["body"]
    seen = upstream["seen"][0]
    assert (seen["method"], seen["url"]) == (
        "GET",
        "http://director.test:8080/v1/tenants/acme/sign-ups",
    )
    assert seen["auth"] == "Bearer admin-token"


@pytest.mark.parametrize("verb", ["approve", "refuse", "withdraw"])
def test_a_decision_goes_to_the_directors_action_as_the_caller(upstream, verb):
    upstream["body"] = {"address": "ann@example.org", "approved": verb == "approve"}
    answer = _client().post(
        f"/api/v1/admin/sign-ups/{verb}", headers=_person, json={"address": "ann@example.org"}
    )
    assert answer.status_code == 200
    seen = upstream["seen"][0]
    assert (seen["method"], seen["url"]) == (
        "POST",
        f"http://director.test:8080/v1/tenants/acme/sign-ups/actions/{verb}",
    )
    assert seen["json"] == {"address": "ann@example.org"}
    assert seen["auth"] == "Bearer admin-token"


@pytest.mark.parametrize("status", [403, 404, 503])
def test_the_directors_refusal_is_the_answer(upstream, status):
    upstream["status"], upstream["body"] = status, {"error": "no"}
    client = _client()
    assert client.get("/api/v1/admin/sign-ups", headers=_person).status_code == status
    answer = client.post(
        "/api/v1/admin/sign-ups/approve", headers=_person, json={"address": "ann@example.org"}
    )
    assert answer.status_code == status
    assert answer.json() == {"error": "no"}


def test_another_tenant_is_named_in_the_path(upstream):
    upstream["body"] = {"signUps": []}
    _client().get("/api/v1/admin/sign-ups?tenant=beta", headers=_person)
    assert upstream["seen"][0]["url"] == "http://director.test:8080/v1/tenants/beta/sign-ups"


@pytest.mark.parametrize(
    "body",
    [{}, {"address": 7}, {"address": "ann@example.org", "approved": True}],
)
def test_a_body_that_is_not_one_address_is_refused_before_the_director_is_asked(upstream, body):
    answer = _client().post("/api/v1/admin/sign-ups/refuse", headers=_person, json=body)
    assert answer.status_code == 422
    assert upstream["seen"] == []
