"""Add academic catalog, profile references and approval workflow."""

import sqlalchemy as sa
from alembic import context, op

revision = "0026_academic_profiles"
down_revision = "0025_account_notifications"
branch_labels = None
depends_on = None


def upgrade():
    # Older installations may have initialized the tables through create_all.
    existing = set() if context.is_offline_mode() else set(sa.inspect(op.get_bind()).get_table_names())
    if "academic_catalog" not in existing:
        op.create_table(
            "academic_catalog",
            sa.Column("id", sa.Integer, primary_key=True),
            sa.Column("kind", sa.String(30), nullable=False),
            sa.Column("parent_id", sa.Integer, sa.ForeignKey("academic_catalog.id")),
            sa.Column("code", sa.String(40), nullable=False),
            sa.Column("name", sa.String(180), nullable=False),
            sa.Column("active", sa.Boolean, server_default=sa.true(), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        )
        op.create_index("uq_academic_catalog_code", "academic_catalog",
                        ["kind", sa.text("coalesce(parent_id, 0)"), sa.text("lower(code)")], unique=True)
        op.create_index("ix_academic_catalog_lookup", "academic_catalog", ["kind", "parent_id", "active"])
    if "academic_profiles" not in existing:
        op.create_table(
            "academic_profiles",
            sa.Column("user_id", sa.Integer, sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
            *(sa.Column(f"{key}_id", sa.Integer, sa.ForeignKey("academic_catalog.id")) for key in
              ("organization", "faculty", "department", "major", "title", "degree", "admission_year", "student_group")),
            sa.Column("institutional_code", sa.String(60)),
            sa.Column("verified_at", sa.DateTime(timezone=True)),
            sa.Column("is_public", sa.Boolean, server_default=sa.false(), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        )
    if "academic_profile_topics" not in existing:
        op.create_table(
            "academic_profile_topics",
            sa.Column("user_id", sa.Integer, sa.ForeignKey("academic_profiles.user_id", ondelete="CASCADE"), primary_key=True),
            sa.Column("topic_id", sa.Integer, sa.ForeignKey("academic_catalog.id"), primary_key=True),
        )
    if "user_avatar_objects" not in existing:
        op.create_table(
            "user_avatar_objects",
            sa.Column("user_id", sa.Integer, sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
            sa.Column("key", sa.String(180), nullable=False, unique=True),
            sa.Column("remote", sa.Boolean, nullable=False),
        )
    if "profile_change_requests" not in existing:
        op.create_table(
            "profile_change_requests",
            sa.Column("id", sa.Integer, primary_key=True),
            sa.Column("user_id", sa.Integer, sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
            sa.Column("proposed", sa.JSON, nullable=False),
            sa.Column("reason", sa.Text, nullable=False),
            sa.Column("status", sa.String(20), server_default="pending", nullable=False),
            sa.Column("reviewer_id", sa.Integer, sa.ForeignKey("users.id", ondelete="SET NULL")),
            sa.Column("review_note", sa.Text),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.Column("reviewed_at", sa.DateTime(timezone=True)),
        )
        op.create_index("ix_profile_change_requests_user_id", "profile_change_requests", ["user_id"])
        op.create_index("ix_profile_change_queue", "profile_change_requests", ["status", "id"])
        op.create_index("uq_pending_profile_change", "profile_change_requests", ["user_id"],
                        unique=True, postgresql_where=sa.text("status = 'pending'"))


def downgrade():
    for name in ("profile_change_requests", "user_avatar_objects", "academic_profile_topics", "academic_profiles", "academic_catalog"):
        op.drop_table(name)
