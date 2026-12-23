"""Settle verified demo earnings that have never been paid in bulk."""
from alembic import op

revision = "0040_demo_payouts"
down_revision = "0039_class_and_demo"
branch_labels = None
depends_on = None


def upgrade():
    # Reuse the original share. A historical bulk request cannot safely be
    # attributed to individual orders, so hold those instructors for review.
    op.execute("""
        INSERT INTO demo_payouts
            (id, instructor_id, order_id, amount, status, reason, reviewed_at)
        SELECT md5('demo-settlement-' || o.id), e.instructor_id, o.id, e.instructor_amount,
               'approved', 'Chi trả tự động từ đơn Demo đã đối soát · ' || o.id, now()
        FROM demo_orders o
        JOIN demo_earnings e ON e.order_id = o.id
        JOIN (
            SELECT order_id, count(*) AS successes, max(amount) AS amount
            FROM demo_payments WHERE status = 'success' GROUP BY order_id
        ) p ON p.order_id = o.id AND p.successes = 1 AND p.amount = o.amount
        WHERE o.status = 'paid' AND e.instructor_amount > 0 AND e.platform_amount >= 0
          AND e.instructor_amount + e.platform_amount = o.amount
          AND NOT EXISTS (
              SELECT 1 FROM demo_refunds r WHERE r.order_id = o.id AND r.status IN ('pending', 'approved')
          )
          AND NOT EXISTS (
              SELECT 1 FROM demo_payouts d WHERE d.instructor_id = e.instructor_id
                AND d.order_id IS NULL AND d.status IN ('approved', 'pending')
          )
        ON CONFLICT (order_id) DO NOTHING
    """)


def downgrade():
    # The prior revision understands order-linked payouts. Keep their audit
    # history, including any later refund, instead of deleting transactions.
    pass
