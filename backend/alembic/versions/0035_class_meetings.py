"""Scheduled teaching sessions."""
from alembic import op
import sqlalchemy as sa

revision = "0035_class_meetings"
down_revision = "0034_support"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table("class_meetings",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("class_id", sa.Integer(), sa.ForeignKey("course_classes.id", ondelete="CASCADE"), nullable=False),
        sa.Column("title", sa.String(180), nullable=False),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ends_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("ends_at > starts_at", name="ck_class_meeting_interval"))
    op.create_index("ix_class_meetings_class_id", "class_meetings", ["class_id"])
    op.create_index("ix_class_meetings_starts_at", "class_meetings", ["starts_at"])


def downgrade():
    op.drop_table("class_meetings")
