"""Private lesson flashcards with an independent review schedule."""
from alembic import op
import sqlalchemy as sa

revision = "0041_study_cards"
down_revision = "0040_demo_payouts"
branch_labels = None
depends_on = None


def upgrade():
    # The application also creates missing tables at startup.
    if sa.inspect(op.get_bind()).has_table("study_cards"):
        return
    op.create_table(
        "study_cards",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("lesson_id", sa.Integer(), sa.ForeignKey("lessons.id", ondelete="CASCADE"), nullable=False),
        sa.Column("question", sa.String(400), nullable=False),
        sa.Column("answer", sa.String(2000), nullable=False),
        sa.Column("step", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("revision", sa.Integer(), nullable=False, server_default="1"),
        *[sa.Column(field, sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False)
          for field in ("due_at", "created_at", "updated_at")],
        sa.UniqueConstraint("user_id", "lesson_id", "question", name="uq_card_question"),
    )
    op.create_index("ix_cards_schedule", "study_cards", ["user_id", "due_at", "id"])
    op.create_index("ix_cards_lesson", "study_cards", ["lesson_id"])


def downgrade():
    op.drop_table("study_cards")
