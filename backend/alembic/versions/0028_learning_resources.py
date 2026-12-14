"""Version reusable questions and learning resources and schedule quizzes."""

import sqlalchemy as sa
from alembic import context, op

revision = "0028_learning_resources"
down_revision = "0027_classes_email_change"
branch_labels = None
depends_on = None


def upgrade():
    inspector = None if context.is_offline_mode() else sa.inspect(op.get_bind())
    existing = set(inspector.get_table_names()) if inspector else set()
    if "bank_questions" not in existing:
        op.create_table(
            "bank_questions",
            sa.Column("id", sa.Integer, primary_key=True),
            sa.Column("course_id", sa.Integer, sa.ForeignKey("courses.id"), nullable=False),
            sa.Column("section_id", sa.Integer, sa.ForeignKey("course_sections.id", ondelete="SET NULL")),
            *(sa.Column(key, sa.String(20), nullable=False) for key in ("difficulty", "bloom", "status")),
            sa.Column("shared", sa.Boolean, nullable=False),
            sa.Column("tags", sa.JSON, nullable=False),
            sa.Column("version", sa.Integer, nullable=False),
        )
        op.create_index("ix_bank_questions_course_id", "bank_questions", ["course_id"])
    if "bank_question_versions" not in existing:
        op.create_table(
            "bank_question_versions",
            sa.Column("id", sa.Integer, primary_key=True),
            sa.Column("question_id", sa.Integer, sa.ForeignKey("bank_questions.id"), nullable=False),
            sa.Column("version", sa.Integer, nullable=False),
            sa.Column("content", sa.JSON, nullable=False),
            sa.Column("source", sa.String(20), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
            sa.UniqueConstraint("question_id", "version"),
        )
        op.create_index("ix_bank_question_versions_question_id", "bank_question_versions", ["question_id"])
    if "library_assets" not in existing:
        op.create_table(
            "library_assets",
            sa.Column("id", sa.Integer, primary_key=True),
            sa.Column("owner_id", sa.Integer, sa.ForeignKey("users.id"), nullable=False),
            sa.Column("title", sa.String(180), nullable=False),
            sa.Column("shared", sa.Boolean, nullable=False),
            sa.Column("archived", sa.Boolean, nullable=False),
            sa.Column("version", sa.Integer, nullable=False),
        )
        op.create_index("ix_library_assets_owner_id", "library_assets", ["owner_id"])
    if "library_versions" not in existing:
        op.create_table(
            "library_versions",
            sa.Column("id", sa.Integer, primary_key=True),
            sa.Column("asset_id", sa.Integer, sa.ForeignKey("library_assets.id"), nullable=False),
            sa.Column("version", sa.Integer, nullable=False),
            sa.Column("filename", sa.String(255), nullable=False),
            sa.Column("file_url", sa.Text, nullable=False),
            sa.Column("storage_key", sa.String(255), nullable=False, unique=True),
            sa.Column("mime_type", sa.String(160), nullable=False),
            sa.Column("size_bytes", sa.Integer, nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
            sa.UniqueConstraint("asset_id", "version"),
        )
        op.create_index("ix_library_versions_asset_id", "library_versions", ["asset_id"])
    quiz_cols = {col["name"] for col in inspector.get_columns("quizzes")} if inspector else set()
    for name in ("opens_at", "closes_at"):
        if name not in quiz_cols:
            op.add_column("quizzes", sa.Column(name, sa.DateTime(timezone=True)))
    if not inspector or "bank_version_id" not in {col["name"] for col in inspector.get_columns("quiz_questions")}:
        op.add_column("quiz_questions", sa.Column("bank_version_id", sa.Integer,
                      sa.ForeignKey("bank_question_versions.id", name="fk_quiz_bank_version")))
    if not inspector or "library_version_id" not in {col["name"] for col in inspector.get_columns("lesson_materials")}:
        op.add_column("lesson_materials", sa.Column("library_version_id", sa.Integer,
                      sa.ForeignKey("library_versions.id", name="fk_material_library_version")))
        op.create_index("ix_lesson_materials_library_version_id", "lesson_materials", ["library_version_id"])
def downgrade():
    op.drop_index("ix_lesson_materials_library_version_id", table_name="lesson_materials")
    op.drop_column("lesson_materials", "library_version_id")
    op.drop_column("quiz_questions", "bank_version_id")
    op.drop_column("quizzes", "opens_at")
    op.drop_column("quizzes", "closes_at")
    for name in ("library_versions", "library_assets", "bank_question_versions", "bank_questions"):
        op.drop_table(name)
