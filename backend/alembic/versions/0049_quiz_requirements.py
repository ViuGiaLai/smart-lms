"""Preserve existing course rules until a teacher marks a quiz as optional."""
from alembic import op

revision = "0049_quiz_requirements"
down_revision = "0048_discovery_course"
branch_labels = depends_on = None


def upgrade():
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.execute("ALTER TABLE quizzes ADD COLUMN is_required boolean NOT NULL DEFAULT true")


def downgrade():
    op.drop_column("quizzes", "is_required")
