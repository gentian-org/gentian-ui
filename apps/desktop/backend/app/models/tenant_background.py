"""The background a tenant's administrator chose for every desktop of the tenant.

One per tenant, and only presentation. A person's own background
(user_shell_prefs) is shown before it.
"""

from __future__ import annotations

from sqlalchemy import LargeBinary, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class TenantBackgroundRow(Base):
    __tablename__ = "tenant_backgrounds"

    tenant: Mapped[str] = mapped_column(String(128), primary_key=True)
    image: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    mime: Mapped[str] = mapped_column(String(64), nullable=False)
    # Who set it, for the record: the subject of the token it came with.
    updated_by: Mapped[str | None] = mapped_column(String(255), nullable=True)
