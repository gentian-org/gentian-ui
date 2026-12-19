"""The cluster's default background.

What is checked: the image is read from the branding storage with a signed
GET of background/<v> and passed on with its type and for good; nothing is
asked of the storage when the desktop was not told where it is, or when `v`
is not a SHA-256; a missing object, or one of a type a background is not
served as, is a 404.
"""

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.routes import cluster_background
from app.core.auth import get_signed_in_user
from app.core.config import Settings, get_settings
from app.services import branding_storage

SHA = "0123456789abcdef" * 4
JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 64
BEARER = {"Authorization": "Bearer person-token"}
ADDRESS = "/api/v1/cluster-background"

CONFIGURED = {
    "BRANDING_S3_ENDPOINT": "http://storage.example:9000",
    "BRANDING_S3_BUCKET": "branding",
    "BRANDING_S3_REGION": "eu-central-1",
    "BRANDING_S3_ACCESS_KEY": "reader",
    "BRANDING_S3_SECRET_KEY": "never-logged",
}


class Store:
    """Answers in the branding storage's place and keeps what it was asked."""

    def __init__(self) -> None:
        self.objects: dict[str, tuple[bytes, str]] = {}
        self.requests: list[httpx.Request] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        stored = self.objects.get(request.url.path)
        if stored is None:
            return httpx.Response(404, content=b"<Error><Code>NoSuchKey</Code></Error>")
        body, mime = stored
        return httpx.Response(200, content=body, headers={"Content-Type": mime})


@pytest.fixture
def store(monkeypatch) -> Store:
    store = Store()
    monkeypatch.setattr(
        branding_storage,
        "new_client",
        lambda: httpx.AsyncClient(transport=httpx.MockTransport(store)),
    )
    return store


def client_for(env: dict[str, str]) -> TestClient:
    app = FastAPI()
    app.include_router(cluster_background.router, prefix="/api/v1")
    settings = Settings(
        AUTH_DISABLED="false",
        OIDC_ISSUER="https://id.desk.gentian.org/auth/realms/acme",
        KERNEL_DOMAIN="desk.gentian.org",
        **env,
    )
    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_signed_in_user] = lambda: {"sub": "alice", "relations": {}}
    return TestClient(app)


@pytest.fixture
def client() -> TestClient:
    return client_for(CONFIGURED)


def test_the_image_is_read_from_the_storage_and_kept_for_good(client, store):
    store.objects[f"/branding/background/{SHA}"] = (JPEG, "image/jpeg")
    answer = client.get(ADDRESS, params={"v": SHA}, headers=BEARER)
    assert answer.status_code == 200
    assert answer.content == JPEG
    assert answer.headers["content-type"] == "image/jpeg"
    assert answer.headers["cache-control"] == "private, max-age=31536000, immutable"
    assert answer.headers["x-content-type-options"] == "nosniff"

    (asked,) = store.requests
    assert asked.method == "GET"
    assert str(asked.url) == f"http://storage.example:9000/branding/background/{SHA}"
    authorization = asked.headers["authorization"]
    assert authorization.startswith("AWS4-HMAC-SHA256 Credential=reader/")
    assert "/eu-central-1/s3/aws4_request" in authorization
    assert "never-logged" not in authorization


def test_a_browser_holding_it_is_answered_without_the_storage(client, store):
    answer = client.get(ADDRESS, params={"v": SHA}, headers={**BEARER, "If-None-Match": f'"{SHA}"'})
    assert answer.status_code == 304
    assert store.requests == []


# The region is not among them: a store that does not care about regions is
# asked under the default one.
@pytest.mark.parametrize("missing", [k for k in CONFIGURED if k != "BRANDING_S3_REGION"])
def test_not_configured_is_a_404_and_asks_nothing(store, missing):
    env = {k: v for k, v in CONFIGURED.items() if k != missing}
    answer = client_for(env).get(ADDRESS, params={"v": SHA}, headers=BEARER)
    assert answer.status_code == 404
    assert store.requests == []


@pytest.mark.parametrize(
    "v",
    ["", SHA.upper(), SHA[:-1], SHA + "0", "../" + SHA[3:], "g" * 64],
)
def test_v_must_be_a_sha256_in_lower_case_hex(client, store, v):
    assert client.get(ADDRESS, params={"v": v}, headers=BEARER).status_code == 422
    assert store.requests == []


def test_a_missing_object_is_a_404(client, store):
    assert client.get(ADDRESS, params={"v": SHA}, headers=BEARER).status_code == 404
    assert len(store.requests) == 1


@pytest.mark.parametrize("mime", ["image/svg+xml", "text/html", "application/octet-stream", ""])
def test_an_object_of_another_type_is_a_404(client, store, mime):
    store.objects[f"/branding/background/{SHA}"] = (b"<svg/>", mime)
    assert client.get(ADDRESS, params={"v": SHA}, headers=BEARER).status_code == 404


def test_an_unreachable_storage_is_a_404(client, monkeypatch):
    def refuse(request):
        raise httpx.ConnectError("refused", request=request)

    monkeypatch.setattr(
        branding_storage,
        "new_client",
        lambda: httpx.AsyncClient(transport=httpx.MockTransport(refuse)),
    )
    assert client.get(ADDRESS, params={"v": SHA}, headers=BEARER).status_code == 404
