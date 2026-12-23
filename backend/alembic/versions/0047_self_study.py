"""Private study material and recall schedule. No course or enrollment is created."""
from alembic import op

revision = "0047_self_study"
down_revision = "0046_card_library"
branch_labels = depends_on = None


def upgrade():
    op.execute("""
        CREATE TABLE study_sources (
          id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
          user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          title varchar(140) NOT NULL,
          goal_date date, notes text NOT NULL DEFAULT '',
          passages jsonb NOT NULL CHECK (jsonb_typeof(passages) = 'array'),
          bookmark integer CHECK (bookmark >= 0 AND bookmark < jsonb_array_length(passages)),
          digest varchar(64) NOT NULL,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now(),
          UNIQUE(user_id, digest)
        )
    """)
    op.execute("""
        CREATE TABLE study_prompts (
          source_id bigint NOT NULL REFERENCES study_sources(id) ON DELETE CASCADE,
          position integer NOT NULL CHECK (position >= 0),
          question text NOT NULL, answer text NOT NULL,
          attempts integer NOT NULL DEFAULT 0, mistakes integer NOT NULL DEFAULT 0,
          streak integer NOT NULL DEFAULT 0, due_at timestamptz NOT NULL DEFAULT now(),
          first_attempt timestamptz, last_attempt timestamptz,
          PRIMARY KEY (source_id, position),
          CHECK (attempts >= mistakes AND mistakes >= 0 AND streak BETWEEN 0 AND attempts)
        )
    """)
    op.execute("CREATE INDEX study_sources_recent ON study_sources(user_id, updated_at DESC, id DESC)")
    op.execute("CREATE INDEX study_prompts_due ON study_prompts(source_id, due_at)")
    for table in ("study_sources", "study_prompts"):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"REVOKE ALL ON {table} FROM PUBLIC")


def downgrade():
    op.drop_table("study_prompts")
    op.drop_table("study_sources")
