"""One durable, invalidating review job per lesson."""
from alembic import op
import sqlalchemy as sa

revision = "0044_lesson_reviews"
down_revision = "0043_private_lms_tables"
branch_labels = depends_on = None


def upgrade():
    op.execute("""
        CREATE TABLE public.lesson_reviews (
            lesson_id integer PRIMARY KEY REFERENCES public.lessons(id) ON DELETE CASCADE,
            revision uuid NOT NULL DEFAULT gen_random_uuid(),
            state text NOT NULL DEFAULT 'queued' CHECK (state IN
                ('queued','processing','ready','empty','failed','quota')),
            attempts integer NOT NULL DEFAULT 0,
            due_at timestamptz NOT NULL DEFAULT now(),
            result jsonb,
            CHECK ((state='ready') = (result IS NOT NULL))
        )
    """)
    op.execute("ALTER TABLE public.lesson_reviews ENABLE ROW LEVEL SECURITY")
    op.execute("CREATE INDEX ix_review_due ON public.lesson_reviews(due_at) WHERE state IN ('queued','processing','quota')")
    op.execute("""
        CREATE FUNCTION public.refresh_lesson_review() RETURNS trigger
        LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
        DECLARE lid integer;
        BEGIN
          IF TG_TABLE_NAME = 'lessons' THEN
            lid := NEW.id;
          ELSE
            lid := CASE WHEN TG_OP='DELETE' THEN OLD.lesson_id ELSE NEW.lesson_id END;
          END IF;
          INSERT INTO public.lesson_reviews(lesson_id,due_at)
            SELECT id, now()+interval '8 seconds' FROM public.lessons WHERE id=lid
          ON CONFLICT (lesson_id) DO UPDATE SET revision=gen_random_uuid(),
            state='queued', attempts=0, result=NULL, due_at=excluded.due_at;
          RETURN NULL;
        END $$""")
    op.execute("""
        CREATE TRIGGER review_new AFTER INSERT ON public.lessons
        FOR EACH ROW EXECUTE FUNCTION public.refresh_lesson_review()
    """)
    op.execute("""
        CREATE TRIGGER review_edit AFTER UPDATE ON public.lessons FOR EACH ROW
        WHEN ((OLD.course_id,OLD.description,OLD.transcript,OLD.video_url,OLD.subtitle_srt)
          IS DISTINCT FROM (NEW.course_id,NEW.description,NEW.transcript,NEW.video_url,NEW.subtitle_srt))
        EXECUTE FUNCTION public.refresh_lesson_review()
    """)
    op.execute("""
        CREATE TRIGGER review_material AFTER INSERT OR DELETE OR UPDATE OF status,file_url
        ON public.lesson_materials FOR EACH ROW EXECUTE FUNCTION public.refresh_lesson_review()
    """)
    if sa.inspect(op.get_bind()).has_table("document_chunks"):
        op.execute("""
            CREATE TRIGGER review_chunk AFTER INSERT OR DELETE OR UPDATE OF content,document_id,chunk_index
            ON public.document_chunks FOR EACH ROW EXECUTE FUNCTION public.refresh_lesson_review()
        """)


def downgrade():
    for table, trigger in (("document_chunks","review_chunk"), ("lesson_materials","review_material"),
                           ("lessons","review_edit"), ("lessons","review_new")):
        if sa.inspect(op.get_bind()).has_table(table):
            op.execute(f"DROP TRIGGER IF EXISTS {trigger} ON public.{table}")
    op.execute("DROP FUNCTION public.refresh_lesson_review()")
    op.drop_table("lesson_reviews")
