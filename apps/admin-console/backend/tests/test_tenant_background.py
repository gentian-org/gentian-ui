"""The tenant's desktop background is relayed to the desktop of this tenant.

The caller's own token goes with it, the desktop's answer comes back
unchanged, and nothing is asked of a desktop this console was not told of or
of another tenant's.
"""

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.routes import tenant_background
from app.core.config import Settings, get_settings

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32
DESKTOP = "http://desktop-api.test:8000/api/v1/tenant-background"


def _settings(**over) -> Settings:
    values = {
        "AUTH_DISABLED": "true",
        "KERNEL_DOMAIN": "desk.gentian.org",
        "TENANT_ID": "acme",
        "DESKTOP_API_URL": "http://desktop-api.test:8000/",
    }
    values.update(over)
    return Settings(**{k: v for k, v in values.items() if v is not None})


def _client(settings: Settings) -> TestClient:
    app = FastAPI()
    app.include_router(tenant_background.router, prefix="/api/v1")
    app.dependency_overrides[get_settings] = lambda: settings
    return TestClient(app, headers={"Authorization": "Bearer person-token"})


@pytest.fixture
def desktop(monkeypatch):
    """The desktop's API, as this console is answered by it."""
    state: dict = {"seen": [], "answer": lambda method: httpx.Response(204)}

    class FakeClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def request(self, method, url, content=None, headers=None):
            state["seen"].append((method, url, content, headers))
            return state["answer"](method)

    monkeypatch.setattr(tenant_background.httpx, "AsyncClient", FakeClient)
    return state


def test_the_image_goes_to_the_desktop_as_the_caller_sent_it(desktop):
    client = _client(_settings())
    answer = client.put(
        "/api/v1/admin/tenant-background", content=PNG, headers={"Content-Type": "image/png"}
    )
    assert answer.status_code == 204
    method, url, content, headers = desktop["seen"][0]
    assert (method, url, content) == ("PUT", DESKTOP, PNG)
    assert headers["Authorization"] == "Bearer person-token"


def test_the_image_comes_back_as_the_desktop_holds_it(desktop):
    desktop["answer"] = lambda method: httpx.Response(
        200, content=PNG, headers={"content-type": "image/png"}
    )
    answer = _client(_settings()).get("/api/v1/admin/tenant-background")
    assert answer.status_code == 200
    assert answer.content == PNG
    assert answer.headers["content-type"] == "image/png"
    assert answer.headers["cache-control"] == "no-store"


@pytest.mark.parametrize("status", [403, 404, 415])
def test_the_desktops_refusal_is_the_answer(desktop, status):
    desktop["answer"] = lambda method: httpx.Response(status, json={"detail": "no"})
    client = _client(_settings())
    assert client.get("/api/v1/admin/tenant-background").status_code == status
    assert client.delete("/api/v1/admin/tenant-background").status_code == status
    assert client.get("/api/v1/admin/tenant-background").json() == {"detail": "no"}


def test_removing_it_is_relayed(desktop):
    assert _client(_settings()).delete("/api/v1/admin/tenant-background").status_code == 204
    assert desktop["seen"][0][:2] == ("DELETE", DESKTOP)


def test_a_larger_image_is_refused_before_the_desktop_is_asked(desktop):
    body = PNG + b"\x00" * tenant_background.MAX_BACKGROUND_BYTES
    answer = _client(_settings()).put("/api/v1/admin/tenant-background", content=body)
    assert answer.status_code == 413
    assert desktop["seen"] == []


def test_without_a_desktop_configured_it_says_so(desktop):
    answer = _client(_settings(DESKTOP_API_URL=None)).get("/api/v1/admin/tenant-background")
    assert answer.status_code == 503
    assert "DESKTOP_API_URL" in answer.json()["detail"]
    assert desktop["seen"] == []


def test_another_tenants_background_is_not_set_from_here(desktop):
    client = _client(_settings())
    assert client.get("/api/v1/admin/tenant-background?tenant=acme").status_code == 204
    answer = client.put("/api/v1/admin/tenant-background?tenant=other", content=PNG)
    assert answer.status_code == 409
    assert len(desktop["seen"]) == 1
