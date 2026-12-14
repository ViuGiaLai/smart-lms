"""Demo refunds and allocation of verified legacy Demo orders."""
from alembic import op
import sqlalchemy as sa

revision = "0037_demo_refunds"
down_revision = "0036_demo_finance"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table("demo_refunds",
        sa.Column("order_id", sa.String(32), sa.ForeignKey("demo_orders.id"), primary_key=True),
        sa.Column("status", sa.String(12), nullable=False),
        sa.Column("reason", sa.Text, nullable=False),
        sa.Column("decision_note", sa.Text),
        sa.Column("reviewer_id", sa.Integer, sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("reviewed_at", sa.DateTime(timezone=True)))
    op.execute("""
        INSERT INTO demo_earnings (order_id, instructor_id, instructor_percent, instructor_amount, platform_amount)
        SELECT o.id, c.instructor_id, 80, round(o.amount * 0.80, 2), o.amount - round(o.amount * 0.80, 2)
        FROM demo_orders o JOIN courses c ON c.id = o.course_id
        WHERE o.status = 'paid' AND (
            SELECT count(*) FROM demo_payments p WHERE p.order_id = o.id AND p.status = 'success'
        ) = 1 AND EXISTS (
            SELECT 1 FROM demo_payments p WHERE p.order_id = o.id AND p.status = 'success' AND p.amount = o.amount
        )
        ON CONFLICT (order_id) DO NOTHING
    """)


def downgrade():
    op.drop_table("demo_refunds")
