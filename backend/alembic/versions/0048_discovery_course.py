"""Link a newly converted proposal to its course. Historical ownership is not inferred."""
from alembic import op

revision = "0048_discovery_course"
down_revision = "0047_self_study"
branch_labels = depends_on = None


def upgrade():
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.execute("""ALTER TABLE discovery_jobs ADD COLUMN converted_course_id integer
               REFERENCES courses(id) ON DELETE SET NULL""")
    op.execute("""CREATE UNIQUE INDEX uq_discovery_converted_course ON discovery_jobs (converted_course_id)
               WHERE converted_course_id IS NOT NULL""")


def downgrade():
    op.drop_column("discovery_jobs", "converted_course_id")
