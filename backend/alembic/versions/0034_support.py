"""Account-scoped support requests."""
from alembic import op
import sqlalchemy as sa

revision = "0034_support"
down_revision = "0033_academic_dates"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table("support_tickets",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("owner_id", sa.Integer, sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("subject", sa.String(160), nullable=False), sa.Column("message", sa.Text, nullable=False),
        sa.Column("response", sa.Text), sa.Column("reviewer_id", sa.Integer, sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("resolved_at", sa.DateTime(timezone=True)))
    op.create_index("ix_support_tickets_owner_id", "support_tickets", ["owner_id"])
    op.create_index("ix_support_tickets_resolved_at", "support_tickets", ["resolved_at"])


def downgrade():
    op.drop_table("support_tickets")
