"""Keep temporary frame bytes separate from the permanent conversation."""
from alembic import op
import sqlalchemy as sa

revision = "0050_chat_frames"
down_revision = "0049_quiz_requirements"
branch_labels = depends_on = None


def upgrade():
    # The API also creates missing tables on startup.
    if not sa.inspect(op.get_bind()).has_table("chat_frames"):
        op.create_table(
            "chat_frames",
            sa.Column("message_id", sa.Integer, sa.ForeignKey("chat_messages.id", ondelete="CASCADE"), primary_key=True),
            sa.Column("second", sa.Integer, nullable=False),
            sa.Column("jpeg", sa.LargeBinary, nullable=False),
            sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False, index=True),
        )


def downgrade():
    op.drop_table("chat_frames")
