"""Academic year and semester date ranges."""
from alembic import op
import sqlalchemy as sa

revision = "0033_academic_dates"
down_revision = "0032_grade_reviews"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("academic_catalog", sa.Column("starts_on", sa.Date))
    op.add_column("academic_catalog", sa.Column("ends_on", sa.Date))
    op.create_check_constraint("ck_academic_period", "academic_catalog",
        "(starts_on IS NULL AND ends_on IS NULL) OR (starts_on IS NOT NULL AND ends_on IS NOT NULL AND starts_on <= ends_on AND kind IN ('semester','academic_year'))")


def downgrade():
    op.drop_constraint("ck_academic_period", "academic_catalog", type_="check")
    op.drop_column("academic_catalog", "ends_on")
    op.drop_column("academic_catalog", "starts_on")
