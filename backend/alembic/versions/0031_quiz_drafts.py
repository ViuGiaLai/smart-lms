"""Persist resumable quiz answers."""
from alembic import op
import sqlalchemy as sa

revision = "0031_quiz_drafts"
down_revision = "0030_class_gradebook"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("quiz_sessions", sa.Column("draft_answers", sa.JSON))
    op.add_column("quiz_sessions", sa.Column("draft_version", sa.Integer, nullable=False, server_default="0"))


def downgrade():
    op.drop_column("quiz_sessions", "draft_version")
    op.drop_column("quiz_sessions", "draft_answers")
