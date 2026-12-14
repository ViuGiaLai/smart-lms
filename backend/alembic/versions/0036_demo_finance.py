"""Demo revenue snapshots and payout requests."""
from alembic import op
import sqlalchemy as sa

revision = "0036_demo_finance"
down_revision = "0035_class_meetings"
branch_labels = None
depends_on = None

def upgrade():
    op.create_table("demo_finance_settings", sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("instructor_percent", sa.Integer, nullable=False, server_default="80"),
        sa.CheckConstraint("id = 1"), sa.CheckConstraint("instructor_percent between 0 and 100"))
    op.execute("INSERT INTO demo_finance_settings (id, instructor_percent) VALUES (1, 80)")
    op.create_table("demo_earnings", sa.Column("order_id", sa.String(32), sa.ForeignKey("demo_orders.id"), primary_key=True),
        sa.Column("instructor_id", sa.Integer, sa.ForeignKey("users.id"), nullable=False),
        sa.Column("instructor_percent", sa.Integer, nullable=False),
        sa.Column("instructor_amount", sa.Numeric(12, 2), nullable=False),
        sa.Column("platform_amount", sa.Numeric(12, 2), nullable=False))
    op.create_index("ix_demo_earnings_instructor_id", "demo_earnings", ["instructor_id"])
    op.create_table("demo_payouts", sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("instructor_id", sa.Integer, sa.ForeignKey("users.id"), nullable=False),
        sa.Column("amount", sa.Numeric(12, 2), nullable=False), sa.Column("status", sa.String(16), nullable=False),
        sa.Column("reason", sa.Text), sa.Column("reviewer_id", sa.Integer, sa.ForeignKey("users.id")),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("reviewed_at", sa.DateTime(timezone=True)))
    op.create_index("ix_demo_payouts_instructor_id", "demo_payouts", ["instructor_id"])

def downgrade():
    op.drop_table("demo_payouts")
    op.drop_table("demo_earnings")
    op.drop_table("demo_finance_settings")
