"""Completion rules, admission requests, attendance and assessed attempts."""
from alembic import op
import sqlalchemy as sa

revision = "0038_learning_outcomes"
down_revision = "0037_demo_refunds"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("courses", sa.Column("certificate_enabled", sa.Boolean(), nullable=False, server_default="true"))
    op.add_column("courses", sa.Column("minimum_grade", sa.Integer(), nullable=False, server_default="5"))
    op.add_column("courses", sa.Column("enrollment_limit", sa.Integer()))
    op.add_column("courses", sa.Column("enrollment_deadline", sa.DateTime(timezone=True)))
    op.add_column("courses", sa.Column("approval_required", sa.Boolean(), nullable=False, server_default="false"))
    op.add_column("courses", sa.Column("prerequisite_id", sa.Integer(), sa.ForeignKey("courses.id")))
    op.add_column("lessons", sa.Column("is_required", sa.Boolean(), nullable=False, server_default="true"))
    op.add_column("assignments", sa.Column("late_until", sa.DateTime(timezone=True)))
    op.add_column("quizzes", sa.Column("max_attempts", sa.Integer()))
    op.add_column("quizzes", sa.Column("shuffle", sa.Boolean(), nullable=False, server_default="false"))
    op.add_column("quiz_questions", sa.Column("kind", sa.String(16), nullable=False, server_default="single"))
    op.alter_column("quiz_questions", "correct_answer", type_=sa.Text())
    op.add_column("quiz_submissions", sa.Column("pending_review", sa.Boolean(), nullable=False, server_default="false"))
    op.add_column("quiz_submissions", sa.Column("review", sa.JSON()))
    op.create_index("ix_quiz_student_attempts", "quiz_submissions", ["quiz_id", "user_id"])
    op.create_index("ix_quiz_pending_deadlines", "quiz_sessions", ["deadline"],
                    postgresql_where=sa.text("submission_id IS NULL"))
    op.create_table("course_certificates",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("course_id", sa.Integer(), sa.ForeignKey("courses.id"), nullable=False),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False, index=True),
        sa.Column("code", sa.String(80), nullable=False, unique=True),
        sa.Column("issued_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True)), sa.Column("reason", sa.Text()),
        sa.UniqueConstraint("course_id", "user_id"))
    op.create_table("enrollment_requests",
        sa.Column("course_id", sa.Integer(), sa.ForeignKey("courses.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("state", sa.String(16), server_default="pending", nullable=False),
        sa.Column("requested_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("reviewer_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("reviewed_at", sa.DateTime(timezone=True)))
    op.create_table("meeting_attendance",
        sa.Column("meeting_id", sa.Integer(), sa.ForeignKey("class_meetings.id"), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), primary_key=True),
        sa.Column("state", sa.String(16), nullable=False),
        sa.Column("recorded_by", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("recorded_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False))


def downgrade():
    # PostgreSQL refuses to narrow long answers. Never truncate submitted data.
    op.alter_column("quiz_questions", "correct_answer", type_=sa.String(10))
    for table in ("meeting_attendance", "enrollment_requests", "course_certificates"):
        op.drop_table(table)
    op.drop_index("ix_quiz_student_attempts", table_name="quiz_submissions")
    op.drop_index("ix_quiz_pending_deadlines", table_name="quiz_sessions")
    for table, fields in {
        "quiz_submissions": ["review", "pending_review"], "quiz_questions": ["kind"],
        "quizzes": ["max_attempts", "shuffle"], "assignments": ["late_until"], "lessons": ["is_required"],
        "courses": ["prerequisite_id", "approval_required", "enrollment_limit", "enrollment_deadline",
                    "minimum_grade", "certificate_enabled"],
    }.items():
        for field in fields:
            op.drop_column(table, field)
