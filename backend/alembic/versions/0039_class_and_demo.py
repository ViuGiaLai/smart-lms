"""Scoped class facilitators, midterm assessment and demo settlements."""
from alembic import op
import sqlalchemy as sa

revision = "0039_class_and_demo"
down_revision = "0038_learning_outcomes"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("course_classes", sa.Column("facilitator_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL")))
    op.create_index("ix_course_classes_facilitator_id", "course_classes", ["facilitator_id"])
    op.add_column("class_grade_policies", sa.Column("midterm_quiz_id", sa.Integer(), sa.ForeignKey("quizzes.id", ondelete="SET NULL")))
    op.add_column("demo_payouts", sa.Column("order_id", sa.String(32), sa.ForeignKey("demo_orders.id")))
    op.create_unique_constraint("uq_demo_payout_order", "demo_payouts", ["order_id"])


def downgrade():
    op.drop_column("demo_payouts", "order_id")
    op.drop_column("class_grade_policies", "midterm_quiz_id")
    op.drop_column("course_classes", "facilitator_id")
