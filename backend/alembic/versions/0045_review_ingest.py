"""Avoid cross-service locks when ingestion and upload share a lesson."""
from alembic import op
import sqlalchemy as sa

revision = "0045_review_ingest"
down_revision = "0044_lesson_reviews"
branch_labels = depends_on = None


def upgrade():
    if not sa.inspect(op.get_bind()).has_table("document_chunks"):
        return
    # An upload may hold the queue row until the AI service commits its vectors.
    # These sources already notify via lessons and lesson_materials on commit.
    op.execute("DROP TRIGGER IF EXISTS review_chunk ON public.document_chunks")
    for event, row in (("INSERT", "NEW"), ("DELETE", "OLD"), ("UPDATE", "NEW")):
        op.execute(f"""
            CREATE TRIGGER review_chunk_{event.lower()} AFTER {event} ON public.document_chunks
            FOR EACH ROW WHEN (coalesce({row}.document_id,'') NOT LIKE 'material:%'
                AND coalesce({row}.document_id,'') NOT LIKE 'youtube-subtitle-%')
            EXECUTE FUNCTION public.refresh_lesson_review()
        """)


def downgrade():
    if not sa.inspect(op.get_bind()).has_table("document_chunks"):
        return
    for event in ("insert","delete","update"):
        op.execute(f"DROP TRIGGER IF EXISTS review_chunk_{event} ON public.document_chunks")
    op.execute("""
        CREATE TRIGGER review_chunk AFTER INSERT OR DELETE OR UPDATE OF content,document_id,chunk_index
        ON public.document_chunks FOR EACH ROW EXECUTE FUNCTION public.refresh_lesson_review()
    """)
