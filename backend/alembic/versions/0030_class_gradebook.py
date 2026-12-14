"""Store class grading weights and per-student published results."""
from alembic import op
import sqlalchemy as sa

revision = "0030_class_gradebook"
down_revision = "0029_class_assignments"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("assignments", sa.Column("rubric", sa.JSON))
    op.add_column("assignment_submissions", sa.Column("draft_grade", sa.JSON))
    op.add_column("assignment_submissions", sa.Column("rubric_scores", sa.JSON))
    op.create_table(
        "class_grade_policies",
        sa.Column("class_id", sa.Integer, sa.ForeignKey("course_classes.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("weights", sa.JSON, nullable=False),
        sa.Column("final_quiz_id", sa.Integer, sa.ForeignKey("quizzes.id", ondelete="SET NULL")),
    )
    op.create_table(
        "published_class_grades",
        sa.Column("class_id", sa.Integer, sa.ForeignKey("course_classes.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("student_id", sa.Integer, sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("result", sa.JSON, nullable=False),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade():
    op.execute("""DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM assignments WHERE rubric IS NOT NULL)
           OR EXISTS (SELECT 1 FROM assignment_submissions WHERE draft_grade IS NOT NULL OR rubric_scores IS NOT NULL)
           OR EXISTS (SELECT 1 FROM published_class_grades)
           OR EXISTS (SELECT 1 FROM class_grade_policies) THEN
            RAISE EXCEPTION 'Gradebook data exists. Restore a matching backup before rollback.';
        END IF;
    END $$""")
    op.drop_table("published_class_grades")
    op.drop_table("class_grade_policies")
    op.drop_column("assignment_submissions", "rubric_scores")
    op.drop_column("assignment_submissions", "draft_grade")
    op.drop_column("assignments", "rubric")
