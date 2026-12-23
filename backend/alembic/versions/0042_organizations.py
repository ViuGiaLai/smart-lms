"""Verified organizations, independent memberships and private updates."""
import sqlalchemy as sa
from alembic import op

revision = "0042_organizations"
down_revision = "0041_study_cards"
branch_labels = None
depends_on = None


def upgrade():
    existing = set(sa.inspect(op.get_bind()).get_table_names())
    if "organizations" not in existing:
        op.create_table(
            "organizations",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("name", sa.String(160), nullable=False),
            sa.Column("kind", sa.String(16), nullable=False),
            sa.Column("proof", sa.String(1000), nullable=False),
            sa.Column("applicant_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False, index=True),
            sa.Column("owner_id", sa.Integer(), sa.ForeignKey("users.id"), index=True),
            sa.Column("reviewer_id", sa.Integer(), sa.ForeignKey("users.id")),
            sa.Column("reviewed_at", sa.DateTime(timezone=True)),
            sa.Column("note", sa.String(500)),
            sa.Column("state", sa.String(16), server_default="pending", nullable=False),
            sa.Column("invite_digest", sa.String(64), unique=True),
            sa.Column("invite_expires", sa.DateTime(timezone=True)),
            sa.Column("transfer_to", sa.Integer(), sa.ForeignKey("users.id")),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.CheckConstraint("state IN ('pending','active','rejected','suspended')"),
            sa.CheckConstraint("kind IN ('school','center','business')"),
        )
        op.create_index("ix_org_state_id", "organizations", ["state", "id"])
    if "organization_members" not in existing:
        op.create_table(
            "organization_members",
            sa.Column("org_id", sa.Integer(), sa.ForeignKey("organizations.id", ondelete="CASCADE"), primary_key=True),
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), primary_key=True),
            sa.Column("state", sa.String(16), server_default="pending", nullable=False),
            sa.Column("role", sa.String(16), server_default="student", nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.CheckConstraint("state IN ('pending','active','left','removed','declined')"),
            sa.CheckConstraint("role IN ('admin','instructor','student')"),
        )
        op.create_index("ix_org_member_user", "organization_members", ["user_id", "state"])
        op.create_index("ix_org_roster", "organization_members", ["org_id", "state", "user_id"])
    if "organization_posts" not in existing:
        op.create_table(
            "organization_posts",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("org_id", sa.Integer(), sa.ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False),
            sa.Column("author_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
            sa.Column("title", sa.String(160), nullable=False),
            sa.Column("body", sa.String(3000), nullable=False),
            sa.Column("course_id", sa.Integer(), sa.ForeignKey("courses.id", ondelete="SET NULL")),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        )
        op.create_index("ix_org_posts", "organization_posts", ["org_id", "id"])


def downgrade():
    op.drop_table("organization_posts")
    op.drop_table("organization_members")
    op.drop_table("organizations")
