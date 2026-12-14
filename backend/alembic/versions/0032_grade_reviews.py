"""Class grade reviews and assignment exemptions."""
import sqlalchemy as sa
from alembic import op

revision = "0032_grade_reviews"
down_revision = "0031_quiz_drafts"
branch_labels = None
depends_on = None


def member_columns():
    return [
        sa.Column("class_id", sa.Integer, sa.ForeignKey("course_classes.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("student_id", sa.Integer, sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
    ]


def upgrade():
    op.create_table("class_grade_appeals", *member_columns(),
                    sa.Column("published_at", sa.DateTime(timezone=True), primary_key=True),
                    sa.Column("reason", sa.String(2000), nullable=False), sa.Column("response", sa.String(2000)),
                    sa.Column("reviewer_id", sa.Integer, sa.ForeignKey("users.id", ondelete="SET NULL")),
                    sa.Column("reviewed_at", sa.DateTime(timezone=True)))
    op.create_table("class_grade_exemptions", *member_columns(),
                    sa.Column("assignment_id", sa.Integer, sa.ForeignKey("assignments.id", ondelete="CASCADE"), primary_key=True),
                    sa.Column("reason", sa.String(2000), nullable=False))


def downgrade():
    op.drop_table("class_grade_exemptions")
    op.drop_table("class_grade_appeals")
