from datetime import datetime
from decimal import Decimal

from sqlalchemy import DateTime, ForeignKey, Numeric, String, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from sqlalchemy.orm import DeclarativeBase
from app.core.database import Base as LiveBase


class Base(DeclarativeBase):
    """Historical mappings for migration tests, excluded from startup DDL."""


for table in ("users", "courses"):
    LiveBase.metadata.tables[table].to_metadata(Base.metadata)


class DemoOrder(Base):
    __tablename__ = "demo_orders"
    __table_args__ = (UniqueConstraint("user_id", "course_id"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id", ondelete="CASCADE"), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    status: Mapped[str] = mapped_column(String(12), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class DemoPayment(Base):
    __tablename__ = "demo_payments"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    order_id: Mapped[str] = mapped_column(ForeignKey("demo_orders.id", ondelete="CASCADE"), index=True)
    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    method: Mapped[str] = mapped_column(String(24), nullable=False)
    status: Mapped[str] = mapped_column(String(12), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
from sqlalchemy import CheckConstraint, Integer, Text

class DemoFinanceSettings(Base):
    __tablename__ = "demo_finance_settings"
    __table_args__ = (CheckConstraint("id = 1"), CheckConstraint("instructor_percent between 0 and 100"))
    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    instructor_percent: Mapped[int] = mapped_column(Integer, nullable=False, server_default="80")


class DemoEarning(Base):
    __tablename__ = "demo_earnings"
    order_id: Mapped[str] = mapped_column(ForeignKey("demo_orders.id"), primary_key=True)
    instructor_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    instructor_percent: Mapped[int] = mapped_column(Integer)
    instructor_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    platform_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2))


class DemoPayout(Base):
    __tablename__ = "demo_payouts"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    instructor_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    order_id: Mapped[str | None] = mapped_column(ForeignKey("demo_orders.id"), unique=True)
    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    status: Mapped[str] = mapped_column(String(16))
    reason: Mapped[str | None] = mapped_column(Text)
    reviewer_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

class DemoRefund(Base):
    __tablename__ = "demo_refunds"
    order_id: Mapped[str] = mapped_column(ForeignKey("demo_orders.id"), primary_key=True)
    status: Mapped[str] = mapped_column(String(12))
    reason: Mapped[str] = mapped_column(Text)
    decision_note: Mapped[str | None] = mapped_column(Text)
    reviewer_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
