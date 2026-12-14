"""Add course classes, class membership and verified email changes."""

import sqlalchemy as sa
from alembic import context, op

revision = "0027_classes_email_change"
down_revision = "0026_academic_profiles"
branch_labels = None
depends_on = None


def upgrade():
    existing = set() if context.is_offline_mode() else set(sa.inspect(op.get_bind()).get_table_names())
    if "course_classes" not in existing:
        op.create_table(
            "course_classes",
            sa.Column("id", sa.Integer, primary_key=True),
            sa.Column("course_id", sa.Integer, sa.ForeignKey("courses.id", ondelete="CASCADE"), nullable=False),
            sa.Column("semester_id", sa.Integer, sa.ForeignKey("academic_catalog.id"), nullable=False),
            sa.Column("name", sa.String(180), nullable=False),
            sa.Column("code", sa.String(24), nullable=False, unique=True),
            sa.Column("invite_hash", sa.String(64), nullable=False, unique=True),
            sa.Column("starts_on", sa.Date, nullable=False),
            sa.Column("ends_on", sa.Date, nullable=False),
            sa.Column("is_open", sa.Boolean, server_default=sa.true(), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.CheckConstraint("ends_on >= starts_on", name="ck_course_class_dates"),
        )
        op.create_index("ix_course_classes_course_id", "course_classes", ["course_id"])
    if "class_memberships" not in existing:
        op.create_table(
            "class_memberships",
            sa.Column("class_id", sa.Integer, sa.ForeignKey("course_classes.id", ondelete="CASCADE"), primary_key=True),
            sa.Column("enrollment_id", sa.Integer, sa.ForeignKey("enrollments.id", ondelete="CASCADE"), primary_key=True),
            sa.Column("joined_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        )
        op.create_index("ix_class_memberships_enrollment_id", "class_memberships", ["enrollment_id"])
    if "email_changes" not in existing:
        op.create_table(
            "email_changes",
            sa.Column("user_id", sa.Integer, sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
            sa.Column("new_email", sa.String(255), nullable=False),
            sa.Column("token_hash", sa.String(64), nullable=False, unique=True),
            sa.Column("token_version", sa.Integer, nullable=False),
            sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        )


def downgrade():
    for name in ("email_changes", "class_memberships", "course_classes"):
        op.drop_table(name)
