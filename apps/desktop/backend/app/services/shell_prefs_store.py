"""Per-user shell preferences persisted in the tenant shell PostgreSQL database."""

from __future__ import annotations

import hashlib
from dataclasses import dataclass

from sqlalchemy import delete

from app.db.tenant_engine import get_tenant_db_session
from app.models.tenant_background import TenantBackgroundRow
from app.models.user_shell_prefs import UserShellPrefsRow

MAX_BACKGROUND_BYTES = 5 * 1024 * 1024
ALLOWED_BACKGROUND_MIMES = {
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/gif",
}


def background_version(data: bytes) -> str:
    """What a background's address is versioned by: its bytes, so the address
    changes whenever the image does, however it was set."""
    return hashlib.sha256(data).hexdigest()[:16]


@dataclass
class ShellPrefsSummary:
    has_background: bool
    # None without a background.
    background_version: str | None
    # The tenant's own background, shown to a person who chose none.
    tenant_background_version: str | None
    prefs_json: dict | None


def get_summary(user_sub: str, tenant: str) -> ShellPrefsSummary:
    with get_tenant_db_session(tenant) as session:
        row = session.get(UserShellPrefsRow, {"user_sub": user_sub, "tenant": tenant})
        has_background = bool(row and row.background and row.background_mime)
        return ShellPrefsSummary(
            has_background=has_background,
            background_version=background_version(row.background) if has_background else None,
            tenant_background_version=(
                None if has_background else _tenant_background_version(session, tenant)
            ),
            prefs_json=row.prefs_json if (row and row.prefs_json) else {}
        )



def get_background(user_sub: str, tenant: str) -> tuple[bytes, str] | None:
    with get_tenant_db_session(tenant) as session:
        row = session.get(UserShellPrefsRow, {"user_sub": user_sub, "tenant": tenant})
        if row and row.background and row.background_mime:
            return row.background, row.background_mime
        return None


def set_background(user_sub: str, tenant: str, data: bytes, mime: str) -> None:
    if len(data) > MAX_BACKGROUND_BYTES:
        raise ValueError("Background image must be 5 MB or smaller")
    if mime not in ALLOWED_BACKGROUND_MIMES:
        raise ValueError("Unsupported image type")

    with get_tenant_db_session(tenant) as session:
        row = session.get(UserShellPrefsRow, {"user_sub": user_sub, "tenant": tenant})
        if row is None:
            row = UserShellPrefsRow(user_sub=user_sub, tenant=tenant)
            session.add(row)
        row.background = data
        row.background_mime = mime


def clear_background(user_sub: str, tenant: str) -> None:
    with get_tenant_db_session(tenant) as session:
        session.execute(
            delete(UserShellPrefsRow).where(
                UserShellPrefsRow.user_sub == user_sub,
                UserShellPrefsRow.tenant == tenant,
            )
        )


# ── the tenant's ────────────────────────────────────────────────────────────


def _tenant_background_version(session, tenant: str) -> str | None:
    row = session.get(TenantBackgroundRow, tenant)
    return background_version(row.image) if row else None


def sniff_background(data: bytes) -> str | None:
    """What an image's bytes are, from how they begin, or None when they are
    none of the kinds a background may be. An SVG is none of them: it is a
    document a browser runs."""
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "image/gif"
    return None


def get_tenant_background(tenant: str) -> tuple[bytes, str] | None:
    with get_tenant_db_session(tenant) as session:
        row = session.get(TenantBackgroundRow, tenant)
        return (row.image, row.mime) if row else None


def set_tenant_background(tenant: str, data: bytes, updated_by: str | None) -> None:
    """Keeps the tenant's background. The type is what the bytes say, never
    what the caller declared."""
    if len(data) > MAX_BACKGROUND_BYTES:
        raise ValueError("Background image must be 5 MB or smaller")
    mime = sniff_background(data)
    if mime is None:
        raise ValueError("Unsupported image type")
    with get_tenant_db_session(tenant) as session:
        row = session.get(TenantBackgroundRow, tenant)
        if row is None:
            row = TenantBackgroundRow(tenant=tenant)
            session.add(row)
        row.image, row.mime, row.updated_by = data, mime, updated_by


def clear_tenant_background(tenant: str) -> None:
    with get_tenant_db_session(tenant) as session:
        session.execute(delete(TenantBackgroundRow).where(TenantBackgroundRow.tenant == tenant))
