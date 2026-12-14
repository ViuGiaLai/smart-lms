"""Allow instructors to assign work to a single class."""
import sqlalchemy as sa
from alembic import op

revision = "0029_class_assignments"
down_revision = "0028_learning_resources"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("assignments", sa.Column("class_id", sa.Integer(), nullable=True))
    op.create_foreign_key("fk_assignments_class", "assignments", "course_classes", ["class_id"], ["id"])
    op.create_index("ix_assignments_class_id", "assignments", ["class_id"])


def downgrade():
    op.execute("""DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM assignments WHERE class_id IS NOT NULL) THEN
            RAISE EXCEPTION 'Class-specific assignments exist. Restore a matching backup before rollback.';
        END IF;
    END $$""")
    op.drop_index("ix_assignments_class_id", table_name="assignments")
    op.drop_constraint("fk_assignments_class", "assignments", type_="foreignkey")
    op.drop_column("assignments", "class_id")
