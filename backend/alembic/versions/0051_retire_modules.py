"""Remove retired modules from public without losing historical records."""
from alembic import op

revision = "0051_retire_modules"
down_revision = "0050_chat_frames"
branch_labels = depends_on = None

TABLES = (
    "organization_members", "organization_posts", "organizations",
    "demo_refunds", "demo_payouts", "demo_earnings", "demo_payments",
    "demo_orders", "demo_finance_settings", "discovery_items", "discovery_jobs",
)


def upgrade():
    op.execute("SET LOCAL lock_timeout = '3s'")
    op.execute("CREATE SCHEMA lms_archive_0051")
    op.execute("REVOKE ALL ON SCHEMA lms_archive_0051 FROM PUBLIC")
    # Keep the old nullable column for clients still using the previous release.
    # Validation aborts the transaction if any deck is still scoped to an org.
    op.execute("ALTER TABLE public.card_sets ADD CONSTRAINT card_sets_retired_org CHECK (org_id IS NULL)")
    op.execute("ALTER TABLE public.card_sets DROP CONSTRAINT card_sets_org_id_fkey")
    for name in TABLES:
        op.execute(f"ALTER TABLE public.{name} SET SCHEMA lms_archive_0051")


def downgrade():
    op.execute("SET LOCAL lock_timeout = '3s'")
    for name in reversed(TABLES):
        op.execute(f"ALTER TABLE lms_archive_0051.{name} SET SCHEMA public")
    op.execute("""ALTER TABLE public.card_sets ADD CONSTRAINT card_sets_org_id_fkey
                  FOREIGN KEY (org_id) REFERENCES public.organizations(id) ON DELETE CASCADE""")
    op.execute("ALTER TABLE public.card_sets DROP CONSTRAINT card_sets_retired_org")
    op.execute("DROP SCHEMA lms_archive_0051 RESTRICT")
