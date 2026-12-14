from datetime import date, datetime

from sqlalchemy import JSON, Boolean, Date, DateTime, ForeignKey, Index, String, Text, func, text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class AcademicCatalogItem(Base):
    __tablename__ = "academic_catalog"
    __table_args__ = (
        Index("uq_academic_catalog_code", "kind", text("coalesce(parent_id, 0)"), text("lower(code)"), unique=True),
        Index("ix_academic_catalog_lookup", "kind", "parent_id", "active"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    kind: Mapped[str] = mapped_column(String(30))
    parent_id: Mapped[int | None] = mapped_column(ForeignKey("academic_catalog.id"))
    code: Mapped[str] = mapped_column(String(40))
    name: Mapped[str] = mapped_column(String(180))
    starts_on: Mapped[date | None] = mapped_column(Date)
    ends_on: Mapped[date | None] = mapped_column(Date)
    active: Mapped[bool] = mapped_column(Boolean, server_default=text("true"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class AcademicProfile(Base):
    __tablename__ = "academic_profiles"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    organization_id: Mapped[int | None] = mapped_column(ForeignKey("academic_catalog.id"))
    faculty_id: Mapped[int | None] = mapped_column(ForeignKey("academic_catalog.id"))
    department_id: Mapped[int | None] = mapped_column(ForeignKey("academic_catalog.id"))
    major_id: Mapped[int | None] = mapped_column(ForeignKey("academic_catalog.id"))
    title_id: Mapped[int | None] = mapped_column(ForeignKey("academic_catalog.id"))
    degree_id: Mapped[int | None] = mapped_column(ForeignKey("academic_catalog.id"))
    admission_year_id: Mapped[int | None] = mapped_column(ForeignKey("academic_catalog.id"))
    student_group_id: Mapped[int | None] = mapped_column(ForeignKey("academic_catalog.id"))
    institutional_code: Mapped[str | None] = mapped_column(String(60))
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    is_public: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class AcademicProfileTopic(Base):
    __tablename__ = "academic_profile_topics"

    user_id: Mapped[int] = mapped_column(ForeignKey("academic_profiles.user_id", ondelete="CASCADE"), primary_key=True)
    topic_id: Mapped[int] = mapped_column(ForeignKey("academic_catalog.id"), primary_key=True)


class UserAvatarObject(Base):
    __tablename__ = "user_avatar_objects"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    key: Mapped[str] = mapped_column(String(180), unique=True)
    remote: Mapped[bool] = mapped_column(Boolean)


class ProfileChangeRequest(Base):
    __tablename__ = "profile_change_requests"
    __table_args__ = (
        Index("uq_pending_profile_change", "user_id", unique=True, postgresql_where=text("status = 'pending'")),
        Index("ix_profile_change_queue", "status", "id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    proposed: Mapped[dict] = mapped_column(JSON)
    reason: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(20), server_default="pending")
    reviewer_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    review_note: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
