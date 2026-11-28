"""The tenant's own desktop background.

What is checked: who may set it (a caller who may change the tenant's
settings, and nobody else), which bytes are taken (a PNG, JPEG, WebP or GIF by
its bytes, never an SVG, never more than 5 MiB), and which background a
person's preferences name (their own, else the tenant's, else none).
"""

import io

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.routes import prefs, tenant_background
from app.core.auth import get_current_user, get_signed_in_user
from app.core.config import Settings, get_settings
from app.services.shell_prefs_store import MAX_BACKGROUND_BYTES

TENANT = "acme"
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32
OTHER_PNG = b"\x89PNG\r\n\x1a\n" + b"\x01" * 32
JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 32
WEBP = b"RIFF\x00\x00\x00\x00WEBP" + b"\x00" * 16
GIF = b"GIF89a" + b"\x00" * 16
SVG = b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
BEARER = {"Authorization": "Bearer person-token"}
ADDRESS = "/api/v1/tenant-background"


class Person:
    def __init__(self) -> None:
        self.sub = "alice"
        self.relations: dict[str, bool] = {"can_enter": True, "can_set_policy": True}

    def __call__(self) -> dict:
        return {"sub": self.sub, "tenant": TENANT, "relations": dict(self.relations)}


@pytest.fixture
def person() -> Person:
    return Person()


@pytest.fixture
def client(person) -> TestClient:
    app = FastAPI()
    app.include_router(prefs.router, prefix="/api/v1")
    app.include_router(tenant_background.router, prefix="/api/v1")
    settings = Settings(
        AUTH_DISABLED="false",
        OIDC_ISSUER="https://id.desk.gentian.org/auth/realms/acme",
        KERNEL_DOMAIN="desk.gentian.org",
        GENTIAN_TENANT=TENANT,
    )
    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_current_user] = person
    app.dependency_overrides[get_signed_in_user] = person
    return TestClient(app)


def put(client, body=PNG, content_type="image/png"):
    return client.put(ADDRESS, content=body, headers={**BEARER, "Content-Type": content_type})


def named(client) -> str | None:
    return client.get("/api/v1/prefs/", headers=BEARER).json()["backgroundUrl"]


# ── who may set it ──────────────────────────────────────────────────────────


def test_whoever_may_change_the_tenants_settings_sets_and_removes_it(client):
    assert client.get(ADDRESS, headers=BEARER).status_code == 404
    assert put(client).status_code == 204
    answer = client.get(ADDRESS, headers=BEARER)
    assert answer.status_code == 200
    assert answer.content == PNG
    assert answer.headers["content-type"] == "image/png"
    assert client.delete(ADDRESS, headers=BEARER).status_code == 204
    assert client.get(ADDRESS, headers=BEARER).status_code == 404


@pytest.mark.parametrize(
    "relations",
    [{}, {"can_enter": True}, {"can_enter": True, "can_install_app": True}],
)
def test_nobody_else_sets_or_removes_it(client, person, relations):
    assert put(client).status_code == 204
    person.relations = relations
    assert put(client, body=OTHER_PNG).status_code == 403
    assert client.delete(ADDRESS, headers=BEARER).status_code == 403
    # Reading it asks nothing: every member's desktop draws it.
    assert client.get(ADDRESS, headers=BEARER).content == PNG


# ── what is taken ───────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    ("body", "mime"),
    [(PNG, "image/png"), (JPEG, "image/jpeg"), (WEBP, "image/webp"), (GIF, "image/gif")],
)
def test_the_type_is_what_the_bytes_say(client, body, mime):
    # Declared as something else on purpose.
    assert put(client, body=body, content_type="application/octet-stream").status_code == 204
    assert client.get(ADDRESS, headers=BEARER).headers["content-type"] == mime


@pytest.mark.parametrize("content_type", ["image/svg+xml", "image/png"])
def test_an_svg_is_refused_whatever_it_is_declared_as(client, content_type):
    assert put(client, body=SVG, content_type=content_type).status_code == 415
    assert client.get(ADDRESS, headers=BEARER).status_code == 404


def test_more_than_five_mebibytes_is_refused(client):
    assert put(client, body=PNG + b"\x00" * MAX_BACKGROUND_BYTES).status_code == 413


# ── which background a person's preferences name ────────────────────────────


def test_a_person_without_their_own_is_named_the_tenants(client):
    assert named(client) is None
    put(client)
    address = named(client)
    assert address.startswith(f"{ADDRESS}?v=")
    answer = client.get(address, headers=BEARER)
    assert answer.content == PNG
    assert "immutable" in answer.headers["cache-control"]
    # It is not the person's own: there is nothing for them to restore.
    assert client.get("/api/v1/prefs/", headers=BEARER).json()["hasBackground"] is False


def test_another_image_moves_the_address(client):
    put(client)
    first = named(client)
    put(client, body=OTHER_PNG)
    assert named(client) != first
    assert client.get(first, headers=BEARER).headers["cache-control"] == "private, no-cache"


def test_a_persons_own_is_shown_before_the_tenants_and_restoring_leads_back(client):
    put(client)
    tenants = named(client)
    upload = client.put(
        "/api/v1/prefs/background",
        files={"file": ("own.jpg", io.BytesIO(JPEG), "image/jpeg")},
        headers=BEARER,
    )
    assert upload.status_code == 204
    own = named(client)
    assert own.startswith("/api/v1/prefs/background?v=")
    assert client.get(own, headers=BEARER).content == JPEG

    assert client.delete("/api/v1/prefs/background", headers=BEARER).status_code == 204
    assert named(client) == tenants


def test_removing_the_tenants_leaves_the_default(client):
    put(client)
    client.delete(ADDRESS, headers=BEARER)
    assert named(client) is None
