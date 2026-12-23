"""Searchable sets and personal review schedules. Existing cards stay private."""
from alembic import op

revision = "0046_card_library"
down_revision = "0045_review_ingest"
branch_labels = depends_on = None


def upgrade():
    op.execute("""
        CREATE TABLE card_sets (
          id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
          owner_id integer REFERENCES users ON DELETE CASCADE,
          title varchar(150), subject varchar(80), cards jsonb,
          visibility text NOT NULL,
          org_id integer REFERENCES organizations ON DELETE CASCADE,
          class_id integer REFERENCES course_classes ON DELETE CASCADE,
          lesson_id integer UNIQUE REFERENCES lessons ON DELETE CASCADE,
          version integer NOT NULL DEFAULT 1,
          updated_at timestamptz NOT NULL DEFAULT now(),
          CHECK ((visibility='lesson' AND lesson_id IS NOT NULL AND owner_id IS NULL AND cards IS NULL)
            OR (visibility IN ('private','public','org','class') AND lesson_id IS NULL
                AND owner_id IS NOT NULL AND title IS NOT NULL AND cards IS NOT NULL
                AND jsonb_array_length(cards) BETWEEN 2 AND 60)),
          CHECK ((visibility='org')=(org_id IS NOT NULL)),
          CHECK ((visibility='class')=(class_id IS NOT NULL))
        )
    """)
    op.execute("CREATE INDEX card_sets_owner ON card_sets(owner_id,updated_at DESC)")
    op.execute("CREATE INDEX card_sets_scope ON card_sets(visibility,updated_at DESC)")
    op.execute("""
        CREATE TABLE card_set_saves (
          user_id integer REFERENCES users ON DELETE CASCADE,
          set_id bigint REFERENCES card_sets ON DELETE CASCADE,
          PRIMARY KEY(user_id,set_id)
        )
    """)
    op.execute("""
        CREATE TABLE card_set_progress (
          user_id integer REFERENCES users ON DELETE CASCADE,
          set_id bigint REFERENCES card_sets ON DELETE CASCADE,
          position integer NOT NULL, version integer NOT NULL,
          step integer NOT NULL, due_at timestamptz NOT NULL,
          PRIMARY KEY(user_id,set_id,position)
        )
    """)
    for table in ("card_sets","card_set_saves","card_set_progress"):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
    op.execute("""
        CREATE FUNCTION public.index_review_cards() RETURNS trigger LANGUAGE plpgsql
        SET search_path = pg_catalog, public AS $$
        BEGIN
          INSERT INTO public.card_sets(lesson_id,visibility) VALUES (NEW.lesson_id,'lesson')
          ON CONFLICT(lesson_id) DO UPDATE SET version=card_sets.version+1,updated_at=now();
          RETURN NULL;
        END $$
    """)
    op.execute("""
        CREATE TRIGGER index_review_cards AFTER INSERT OR UPDATE ON lesson_reviews
        FOR EACH ROW WHEN (NEW.state='ready') EXECUTE FUNCTION public.index_review_cards()
    """)
    op.execute("""
        INSERT INTO card_sets(lesson_id,visibility)
        SELECT lesson_id,'lesson' FROM lesson_reviews WHERE state='ready' ON CONFLICT DO NOTHING
    """)


def downgrade():
    op.execute("DROP TRIGGER index_review_cards ON lesson_reviews")
    op.execute("DROP FUNCTION public.index_review_cards()")
    op.drop_table("card_set_progress")
    op.drop_table("card_set_saves")
    op.drop_table("card_sets")
