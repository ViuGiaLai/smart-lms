"""Keep new private LMS records behind the backend on Supabase."""
from alembic import op
import sqlalchemy as sa

revision = "0043_private_lms_tables"
down_revision = "0042_organizations"
branch_labels = None
depends_on = None


def upgrade():
    db = op.get_bind()
    if not db.scalar(sa.text("SELECT EXISTS (SELECT FROM pg_roles WHERE rolname='anon')")):
        return
    for table in ("course_certificates", "enrollment_requests", "meeting_attendance",
                  "study_cards", "organizations", "organization_members", "organization_posts"):
        op.execute(f'ALTER TABLE public."{table}" ENABLE ROW LEVEL SECURITY')


def downgrade():
    # Keep access restrictions when rolling back application code.
    pass
