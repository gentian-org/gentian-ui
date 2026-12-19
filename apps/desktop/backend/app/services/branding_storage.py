"""Reading an object from the cluster's branding storage.

The storage is S3-compatible, and the desktop only ever reads one object at
a time with a key that may read background/* and nothing else. A GET signed
with AWS Signature Version 4 is all that takes, so it is signed here with the
standard library and sent with httpx rather than pulling in an S3 SDK.

Addresses are path-style (<endpoint>/<bucket>/<key>): every S3-compatible
store answers them, where virtual-hosted names depend on the store's DNS.
"""

from __future__ import annotations

import hashlib
import hmac
from dataclasses import dataclass
from datetime import UTC, datetime
from urllib.parse import quote, urlsplit

import httpx

from app.core.config import Settings

# The hash of an empty body: a GET sends none, and S3 wants it named.
_EMPTY_BODY_SHA256 = hashlib.sha256(b"").hexdigest()
# What a store that does not care about regions (MinIO, most others) accepts.
_DEFAULT_REGION = "us-east-1"

_CONNECT_TIMEOUT = 5.0
_READ_TIMEOUT = 30.0


@dataclass(frozen=True)
class BrandingStorage:
    endpoint: str
    bucket: str
    region: str
    access_key: str
    secret_key: str

    def object_url(self, key: str) -> str:
        parts = urlsplit(self.endpoint)
        return f"{parts.scheme}://{parts.netloc}{self._object_path(key)}"

    def _object_path(self, key: str) -> str:
        base = urlsplit(self.endpoint).path.rstrip("/")
        return f"{base}/{quote(self.bucket, safe='')}/{quote(key, safe='/')}"

    def signed_get_headers(self, key: str, now: datetime | None = None) -> dict[str, str]:
        """The headers that make a GET of `key` one the store accepts."""
        now = now or datetime.now(UTC)
        amz_date = now.strftime("%Y%m%dT%H%M%SZ")
        day = now.strftime("%Y%m%d")
        host = urlsplit(self.endpoint).netloc
        headers = {
            "host": host,
            "x-amz-content-sha256": _EMPTY_BODY_SHA256,
            "x-amz-date": amz_date,
        }
        signed = ";".join(sorted(headers))
        canonical_request = "\n".join(
            [
                "GET",
                self._object_path(key),
                "",
                "".join(f"{name}:{headers[name]}\n" for name in sorted(headers)),
                signed,
                _EMPTY_BODY_SHA256,
            ]
        )
        scope = f"{day}/{self.region}/s3/aws4_request"
        string_to_sign = "\n".join(
            [
                "AWS4-HMAC-SHA256",
                amz_date,
                scope,
                hashlib.sha256(canonical_request.encode()).hexdigest(),
            ]
        )
        signing_key = _hmac(("AWS4" + self.secret_key).encode(), day)
        for part in (self.region, "s3", "aws4_request"):
            signing_key = _hmac(signing_key, part)
        signature = hmac.new(signing_key, string_to_sign.encode(), hashlib.sha256).hexdigest()
        return {
            # Sent as signed: a Host httpx derived itself could differ in its port.
            "Host": host,
            "x-amz-content-sha256": _EMPTY_BODY_SHA256,
            "x-amz-date": amz_date,
            "Authorization": (
                f"AWS4-HMAC-SHA256 Credential={self.access_key}/{scope}, "
                f"SignedHeaders={signed}, Signature={signature}"
            ),
        }


def _hmac(key: bytes, message: str) -> bytes:
    return hmac.new(key, message.encode(), hashlib.sha256).digest()


def branding_storage(settings: Settings) -> BrandingStorage | None:
    """The storage, or None when this desktop was not told where it is."""
    endpoint = (settings.branding_s3_endpoint or "").strip().rstrip("/")
    bucket = (settings.branding_s3_bucket or "").strip()
    access_key = (
        settings.branding_s3_access_key.get_secret_value()
        if settings.branding_s3_access_key
        else ""
    )
    secret_key = (
        settings.branding_s3_secret_key.get_secret_value()
        if settings.branding_s3_secret_key
        else ""
    )
    if not (endpoint and bucket and access_key and secret_key):
        return None
    if "://" not in endpoint:
        endpoint = f"https://{endpoint}"
    return BrandingStorage(
        endpoint=endpoint,
        bucket=bucket,
        region=(settings.branding_s3_region or "").strip() or _DEFAULT_REGION,
        access_key=access_key,
        secret_key=secret_key,
    )


def new_client() -> httpx.AsyncClient:
    """The client an object is read with. A function of its own so that tests
    can answer in the store's place."""
    return httpx.AsyncClient(timeout=httpx.Timeout(_READ_TIMEOUT, connect=_CONNECT_TIMEOUT))
