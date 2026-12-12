-- Projects v3 — a minimal shared board of PROJECTS for the two participants.
-- Replacement surface for the v1 task kanban (20261110120000): the v1 tables
-- (project_tasks, project_task_comments, project_task_activity) stay in place
-- but dormant — nothing reads or writes them anymore. No destructive change.
--
-- Model, deliberately small:
--   project_cards        one card = one project, four fixed statuses, an
--                        optional "carrier" (the participant who took it)
--   project_card_todos   per-card todo list (the project's advancement)
--   project_card_notes   chronological notes/updates authored by participants
--   project_card_files   uploaded images/files (Supabase Storage bucket
--                        `project-files`, private, served via signed URLs)
--
-- Access model identical to v1: the app queries through the service-role
-- server client and applies the participant allowlist at the API layer
-- (src/modules/projects/lib/guard.ts). The RLS policies below mirror that
-- allowlist for direct console access (belt-and-braces).
--
-- Ordering: `position` is a gap-based double precision rank per column. Moves
-- are computed at the API layer (midpoint between neighbours, renormalizing a
-- column when gaps collapse) — no RPC needed at this board's scale.

-- ─── 1. Cards ───────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS project_cards (
  id         UUID            PRIMARY KEY DEFAULT gen_random_uuid(),
  title      TEXT            NOT NULL,
  -- Fixed columns: À faire / En cours / En pause / Terminé.
  status     TEXT            NOT NULL DEFAULT 'todo'
             CONSTRAINT project_cards_status_check
             CHECK (status IN ('todo', 'doing', 'paused', 'done')),
  -- Gap-based rank within the column (lower = higher in the column).
  position   DOUBLE PRECISION NOT NULL DEFAULT 9223372036854775807,
  -- The participant who "took" the project. NULL = nobody is on it.
  -- Validated against project_participants at the API layer, not against all users.
  carrier_id UUID            NULL REFERENCES users(id) ON DELETE SET NULL,
  -- Set when the card enters 'done'; keeps the Terminé column readable (recent first).
  done_at    TIMESTAMPTZ     NULL,
  -- Optimistic concurrency: mutations send the version they read.
  version    INTEGER         NOT NULL DEFAULT 1,
  created_by UUID            NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ     NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ     NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS project_cards_board_idx
  ON project_cards (status, position);
CREATE INDEX IF NOT EXISTS project_cards_carrier_idx
  ON project_cards (carrier_id) WHERE carrier_id IS NOT NULL;

ALTER TABLE project_cards ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policy WHERE polname = 'project_cards_select'
  ) THEN
    CREATE POLICY "project_cards_select" ON project_cards
      FOR SELECT USING (
        EXISTS (SELECT 1 FROM project_participants pp WHERE pp.user_id = auth.uid())
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policy WHERE polname = 'project_cards_write'
  ) THEN
    CREATE POLICY "project_cards_write" ON project_cards
      FOR ALL USING (
        EXISTS (SELECT 1 FROM project_participants pp WHERE pp.user_id = auth.uid())
      );
  END IF;
END
$$;

COMMENT ON TABLE project_cards IS
  'Projects v3: shared board of projects for the explicit participant allowlist. One card = one project; carrier = the participant who took it.';
COMMENT ON COLUMN project_cards.version IS
  'Optimistic-concurrency counter; mutations must send the version they read, stale writes are rejected.';

-- ─── 2. Todos ───────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS project_card_todos (
  id         UUID            PRIMARY KEY DEFAULT gen_random_uuid(),
  card_id    UUID            NOT NULL REFERENCES project_cards(id) ON DELETE CASCADE,
  label      TEXT            NOT NULL,
  done       BOOLEAN         NOT NULL DEFAULT false,
  position   DOUBLE PRECISION NOT NULL DEFAULT 9223372036854775807,
  created_at TIMESTAMPTZ     NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS project_card_todos_card_idx
  ON project_card_todos (card_id, position);

ALTER TABLE project_card_todos ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policy WHERE polname = 'project_card_todos_select'
  ) THEN
    CREATE POLICY "project_card_todos_select" ON project_card_todos
      FOR SELECT USING (
        EXISTS (SELECT 1 FROM project_participants pp WHERE pp.user_id = auth.uid())
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policy WHERE polname = 'project_card_todos_write'
  ) THEN
    CREATE POLICY "project_card_todos_write" ON project_card_todos
      FOR ALL USING (
        EXISTS (SELECT 1 FROM project_participants pp WHERE pp.user_id = auth.uid())
      );
  END IF;
END
$$;

COMMENT ON TABLE project_card_todos IS
  'Projects v3: todo list inside a project card (the project''s advancement).';

-- ─── 3. Notes ───────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS project_card_notes (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  card_id      UUID        NOT NULL REFERENCES project_cards(id) ON DELETE CASCADE,
  author_id    UUID        NULL REFERENCES users(id) ON DELETE SET NULL,
  -- Denormalized so the attribution survives a later user-row deletion.
  author_name  TEXT        NULL,
  author_email TEXT        NULL,
  body         TEXT        NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS project_card_notes_card_idx
  ON project_card_notes (card_id, created_at);

ALTER TABLE project_card_notes ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policy WHERE polname = 'project_card_notes_select'
  ) THEN
    CREATE POLICY "project_card_notes_select" ON project_card_notes
      FOR SELECT USING (
        EXISTS (SELECT 1 FROM project_participants pp WHERE pp.user_id = auth.uid())
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policy WHERE polname = 'project_card_notes_write'
  ) THEN
    CREATE POLICY "project_card_notes_write" ON project_card_notes
      FOR ALL USING (
        EXISTS (SELECT 1 FROM project_participants pp WHERE pp.user_id = auth.uid())
      );
  END IF;
END
$$;

COMMENT ON TABLE project_card_notes IS
  'Projects v3: chronological notes/updates on a project, attributed to the author (author_name/email denormalized).';

-- ─── 4. Files ───────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS project_card_files (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  card_id      UUID        NOT NULL REFERENCES project_cards(id) ON DELETE CASCADE,
  uploader_id  UUID        NULL REFERENCES users(id) ON DELETE SET NULL,
  -- Object path inside the `project-files` bucket; unique so a row always
  -- maps to exactly one stored object.
  storage_path TEXT        NOT NULL UNIQUE,
  file_name    TEXT        NOT NULL,
  mime_type    TEXT        NOT NULL,
  size_bytes   BIGINT      NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS project_card_files_card_idx
  ON project_card_files (card_id, created_at);

ALTER TABLE project_card_files ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policy WHERE polname = 'project_card_files_select'
  ) THEN
    CREATE POLICY "project_card_files_select" ON project_card_files
      FOR SELECT USING (
        EXISTS (SELECT 1 FROM project_participants pp WHERE pp.user_id = auth.uid())
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policy WHERE polname = 'project_card_files_write'
  ) THEN
    CREATE POLICY "project_card_files_write" ON project_card_files
      FOR ALL USING (
        EXISTS (SELECT 1 FROM project_participants pp WHERE pp.user_id = auth.uid())
      );
  END IF;
END
$$;

COMMENT ON TABLE project_card_files IS
  'Projects v3: images/files attached to a project (private bucket, signed URLs served through the API).';

-- ─── 5. Storage bucket (private) ────────────────────────────────────────────

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'project-files',
  'project-files',
  false,
  8388608,  -- 8MB
  ARRAY[
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp',
    'text/plain',
    'text/csv'
  ]
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Storage RLS: objects are only touched server-side via signed upload/download
-- URLs (same model as employee-docs); no client-facing storage policies.
