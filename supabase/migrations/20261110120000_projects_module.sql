-- Projects — shared Kanban for cross-shop projects, improvements and follow-ups.
-- Additive: no existing table or consumer changes.
--
-- Scope is a private collaboration space for an explicit set of two
-- participants (project_participants). It deliberately does NOT piggyback on
-- the generic owner/admin module-bypass: an owner or admin who is not listed
-- in project_participants has no access, and membership must be granted
-- explicitly.
--
-- Access model: the app always queries through the service-role server client,
-- which bypasses RLS and applies the participant allowlist at the API layer
-- (src/modules/projects/lib/guard.ts). The RLS policies below mirror that
-- allowlist for direct console access (belt-and-braces, same shape as the
-- loyverse_item_groups pattern).
--
-- Ordering: `position` is a gap-based double precision rank per column.
-- Moves and within-column renormalizations happen in dedicated RPC functions
-- (project_task_move) so a multi-row ordering change is applied atomically and
-- a concurrent stale edit is rejected via the row `version` column instead of
-- silently overwriting.
--
-- Dates: due_date and follow_up_date are calendar dates in shop local time
-- (Asia/Bangkok). The application never compares them to a UTC "today".
-- Done and archived tasks are excluded from overdue logic in the app.

-- ─── 1. Participants — explicit allowlist of who may read/write the board ───

CREATE TABLE IF NOT EXISTS project_participants (
  user_id    UUID        PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  added_by   UUID        NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE project_participants IS
  'Projects: explicit allowlist of the two platform users who may read and write the shared board. Owners/admins are NOT granted implicitly.';

ALTER TABLE project_participants ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policy WHERE polname = 'project_participants_select'
  ) THEN
    CREATE POLICY "project_participants_select" ON project_participants
      FOR SELECT USING (
        user_id = auth.uid()
        OR EXISTS (
          SELECT 1 FROM users u
          WHERE u.id = auth.uid() AND u.global_role = 'owner'
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policy WHERE polname = 'project_participants_owner_write'
  ) THEN
    CREATE POLICY "project_participants_owner_write" ON project_participants
      FOR ALL USING (
        EXISTS (
          SELECT 1 FROM users u
          WHERE u.id = auth.uid() AND u.global_role = 'owner'
        )
      );
  END IF;
END
$$;

-- ─── 2. Tasks ───────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS project_tasks (
  id            UUID           PRIMARY KEY DEFAULT gen_random_uuid(),
  title         TEXT           NOT NULL,
  description   TEXT           NOT NULL DEFAULT '',
  -- Fixed board columns (V1)
  status        TEXT           NOT NULL DEFAULT 'ideas'
                CONSTRAINT project_tasks_status_check
                CHECK (status IN ('ideas', 'planned', 'in_progress', 'waiting', 'done')),
  -- Gap-based rank within the column (lower = higher in the column). Kept in
  -- canonical shape 1,2,3,… by project_task_move; intermediate fractional
  -- values exist only transiently between renormalizations.
  position      DOUBLE PRECISION NOT NULL DEFAULT 9223372036854775807,
  -- One accountable participant, or NULL = unassigned. Validated against
  -- project_participants at the API layer (NOT against all users).
  assignee_id   UUID           NULL REFERENCES users(id) ON DELETE SET NULL,
  -- Explicit cross-shop scope — never a synthetic location row.
  is_cross_shop BOOLEAN        NOT NULL DEFAULT false,
  -- One or several existing shops (locations.id). Empty when is_cross_shop.
  location_ids  UUID[]         NOT NULL DEFAULT '{}',
  importance    TEXT           NOT NULL DEFAULT 'medium'
                CONSTRAINT project_tasks_importance_check
                CHECK (importance IN ('low', 'medium', 'high')),
  urgency       TEXT           NOT NULL DEFAULT 'medium'
                CONSTRAINT project_tasks_urgency_check
                CHECK (urgency IN ('low', 'medium', 'high')),
  horizon       TEXT           NOT NULL DEFAULT 'later'
                CONSTRAINT project_tasks_horizon_check
                CHECK (horizon IN ('this_month', 'this_quarter', 'later')),
  next_action   TEXT           NOT NULL DEFAULT '',
  -- Calendar dates (shop local time, Asia/Bangkok) — kept separate on purpose.
  due_date      DATE           NULL,
  follow_up_date DATE          NULL,
  -- [{ id: string, label: string, done: boolean }]
  checklist     JSONB          NOT NULL DEFAULT '[]'::jsonb,
  -- [{ id: string, label: string, url: string }] — named reference links,
  -- including Google Drive links.
  links         JSONB          NOT NULL DEFAULT '[]'::jsonb,
  archived_at   TIMESTAMPTZ    NULL,
  -- Optimistic concurrency: mutations send the version they read; a mismatch
  -- rejects the write instead of silently overwriting the other user’s edit.
  version       INTEGER        NOT NULL DEFAULT 1,
  created_by    UUID           NULL REFERENCES users(id) ON DELETE SET NULL,
  updated_by    UUID           NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ    NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ    NOT NULL DEFAULT now(),
  CONSTRAINT project_tasks_scope_shape_check CHECK (
    (is_cross_shop AND cardinality(location_ids) = 0)
    OR (NOT is_cross_shop)
  ),
  CONSTRAINT project_tasks_checklist_shape_check CHECK (
    jsonb_typeof(checklist) = 'array'
  ),
  CONSTRAINT project_tasks_links_shape_check CHECK (
    jsonb_typeof(links) = 'array'
  )
);

CREATE INDEX IF NOT EXISTS project_tasks_board_idx
  ON project_tasks (archived_at, status, position);
CREATE INDEX IF NOT EXISTS project_tasks_updated_idx
  ON project_tasks (updated_at DESC);
CREATE INDEX IF NOT EXISTS project_tasks_due_idx
  ON project_tasks (due_date) WHERE due_date IS NOT NULL;
CREATE INDEX IF NOT EXISTS project_tasks_assignee_idx
  ON project_tasks (assignee_id) WHERE assignee_id IS NOT NULL;

ALTER TABLE project_tasks ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policy WHERE polname = 'project_tasks_select'
  ) THEN
    CREATE POLICY "project_tasks_select" ON project_tasks
      FOR SELECT USING (
        EXISTS (SELECT 1 FROM project_participants pp WHERE pp.user_id = auth.uid())
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policy WHERE polname = 'project_tasks_write'
  ) THEN
    CREATE POLICY "project_tasks_write" ON project_tasks
      FOR ALL USING (
        EXISTS (SELECT 1 FROM project_participants pp WHERE pp.user_id = auth.uid())
      );
  END IF;
END
$$;

COMMENT ON TABLE project_tasks IS
  'Projects: shared Kanban tasks with fixed columns, gap-based ordering, explicit cross-shop/shop scope and version-based optimistic concurrency.';
COMMENT ON COLUMN project_tasks.follow_up_date IS
  'Calendar date to chase/follow up — deliberately separate from due_date (delivery deadline).';
COMMENT ON COLUMN project_tasks.version IS
  'Optimistic-concurrency counter; mutations must send the version they read, stale writes are rejected.';

-- ─── 3. Comments ────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS project_task_comments (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id    UUID        NOT NULL REFERENCES project_tasks(id) ON DELETE CASCADE,
  author_id  UUID        NULL REFERENCES users(id) ON DELETE SET NULL,
  -- Denormalized so the attribution survives a later user-row deletion.
  author_name  TEXT      NULL,
  author_email TEXT      NULL,
  body       TEXT        NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS project_task_comments_task_idx
  ON project_task_comments (task_id, created_at);

ALTER TABLE project_task_comments ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policy WHERE polname = 'project_task_comments_select'
  ) THEN
    CREATE POLICY "project_task_comments_select" ON project_task_comments
      FOR SELECT USING (
        EXISTS (SELECT 1 FROM project_participants pp WHERE pp.user_id = auth.uid())
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policy WHERE polname = 'project_task_comments_write'
  ) THEN
    CREATE POLICY "project_task_comments_write" ON project_task_comments
      FOR ALL USING (
        EXISTS (SELECT 1 FROM project_participants pp WHERE pp.user_id = auth.uid())
      );
  END IF;
END
$$;

COMMENT ON TABLE project_task_comments IS
  'Projects: short comments on a task, attributed to the author (author_name/email denormalized).';

-- ─── 4. Activity history ────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS project_task_activity (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id    UUID        NOT NULL REFERENCES project_tasks(id) ON DELETE CASCADE,
  actor_id   UUID        NULL REFERENCES users(id) ON DELETE SET NULL,
  actor_name TEXT        NULL,
  actor_email TEXT       NULL,
  kind       TEXT        NOT NULL
             CONSTRAINT project_task_activity_kind_check
             CHECK (kind IN ('created', 'updated', 'archived', 'restored', 'status',
                             'assignment', 'moved', 'comment')),
  detail     JSONB       NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS project_task_activity_task_idx
  ON project_task_activity (task_id, created_at DESC);

ALTER TABLE project_task_activity ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policy WHERE polname = 'project_task_activity_select'
  ) THEN
    CREATE POLICY "project_task_activity_select" ON project_task_activity
      FOR SELECT USING (
        EXISTS (SELECT 1 FROM project_participants pp WHERE pp.user_id = auth.uid())
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policy WHERE polname = 'project_task_activity_write'
  ) THEN
    CREATE POLICY "project_task_activity_write" ON project_task_activity
      FOR ALL USING (
        EXISTS (SELECT 1 FROM project_participants pp WHERE pp.user_id = auth.uid())
      );
  END IF;
END
$$;

COMMENT ON TABLE project_task_activity IS
  'Projects: compact per-task history (creation, status/assignment moves, field changes), not a global audit dashboard.';

-- ─── 5. Module key for admin grant UI / module visibility plumbing ─────────

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'user_module_access_module_key_check'
  ) THEN
    ALTER TABLE user_module_access DROP CONSTRAINT user_module_access_module_key_check;
  END IF;
END
$$;

ALTER TABLE user_module_access
  ADD CONSTRAINT user_module_access_module_key_check CHECK (
    module_key IN ('reviews', 'documents', 'animals', 'schedules', 'accounting',
                   'reports', 'admin', 'contacts', 'wiki', 'brand', 'loyverse',
                   'loyverse_preview', 'challenges', 'attendance', 'payments',
                   'direction', 'projects')
  );

-- ─── 6. Atomic move / reorder RPC ───────────────────────────────────────────
--
-- project_task_move: the ONLY sanctioned way to change status/position.
--
--   p_mode 'append'  → destination column canonical bottom (filtered moves
--                      append; drop at end of a column).
--   p_mode 'top'     → destination column canonical top (drop into an empty
--                      column, or drag to the very top).
--   p_mode 'after'   → insert right after p_after_id (downward drag).
--   p_mode 'before'  → insert right before p_after_id (upward drag).
--
-- The moved row must match p_version (optimistic concurrency) and the whole
-- reordering applies in a single transaction. Hidden (filtered-out) tasks keep
-- their canonical order: the server computes positions from stored data,
-- never from a client-provided subset.

CREATE OR REPLACE FUNCTION project_task_move(
  p_task_id  UUID,
  p_version  INTEGER,
  p_status   TEXT,
  p_mode     TEXT DEFAULT 'after',      -- 'append' | 'top' | 'after'
  p_after_id UUID DEFAULT NULL,
  p_actor_id UUID DEFAULT NULL
)
RETURNS TEXT   -- 'ok' | 'conflict' | 'unknown_task' | 'invalid' | 'actor_not_allowed'
LANGUAGE plpgsql
AS $$
DECLARE
  v_old       RECORD;
  v_next      RECORD;
  v_new_pos   DOUBLE PRECISION;
  v_min       DOUBLE PRECISION;
  v_max       DOUBLE PRECISION;
  v_after_pos DOUBLE PRECISION;
  v_next_pos  DOUBLE PRECISION;
  v_count     INTEGER;
  v_min_gap   DOUBLE PRECISION;
BEGIN
  IF (SELECT NOT EXISTS (SELECT 1 FROM project_participants pp WHERE pp.user_id = p_actor_id)) THEN
    RETURN 'actor_not_allowed';
  END IF;

  SELECT * INTO v_old
    FROM project_tasks
   WHERE id = p_task_id
     FOR UPDATE;
  IF NOT FOUND OR v_old.id IS NULL THEN
    RETURN 'unknown_task';
  END IF;

  IF v_old.archived_at IS NOT NULL THEN
    RETURN 'invalid';
  END IF;

  IF v_old.version IS DISTINCT FROM p_version THEN
    RETURN 'conflict';
  END IF;

  IF p_status NOT IN ('ideas', 'planned', 'in_progress', 'waiting', 'done') THEN
    RETURN 'invalid';
  END IF;

  -- Resolve the insertion point in the destination column's canonical order.
  SELECT min(position), max(position) INTO v_min, v_max
    FROM project_tasks
   WHERE status = p_status AND archived_at IS NULL AND id <> p_task_id;

  IF p_mode = 'top' THEN
    v_new_pos := COALESCE(v_min, 1) - 1;
  ELSIF p_mode = 'append' THEN
    v_new_pos := COALESCE(v_max, 0) + 1;
  ELSIF p_mode = 'after' THEN
    IF p_after_id IS NULL THEN
      RETURN 'invalid';
    END IF;
    SELECT position INTO v_after_pos
      FROM project_tasks
     WHERE id = p_after_id AND status = p_status AND archived_at IS NULL
       AND id <> p_task_id;
    IF v_after_pos IS NULL THEN
      RETURN 'invalid';
    END IF;
    SELECT min(position) INTO v_next_pos
      FROM project_tasks
     WHERE status = p_status AND archived_at IS NULL
       AND id <> p_task_id AND position > v_after_pos;
    IF v_next_pos IS NULL THEN
      v_new_pos := v_after_pos + 1;
    ELSE
      v_new_pos := (v_after_pos + v_next_pos) / 2.0;
    END IF;
  ELSIF p_mode = 'before' THEN
    IF p_after_id IS NULL THEN
      RETURN 'invalid';
    END IF;
    SELECT position INTO v_after_pos
      FROM project_tasks
     WHERE id = p_after_id AND status = p_status AND archived_at IS NULL
       AND id <> p_task_id;
    IF v_after_pos IS NULL THEN
      RETURN 'invalid';
    END IF;
    SELECT max(position) INTO v_next_pos
      FROM project_tasks
     WHERE status = p_status AND archived_at IS NULL
       AND id <> p_task_id AND position < v_after_pos;
    IF v_next_pos IS NULL THEN
      v_new_pos := v_after_pos - 1;
    ELSE
      v_new_pos := (v_after_pos + v_next_pos) / 2.0;
    END IF;
  ELSE
    RETURN 'invalid';
  END IF;

  UPDATE project_tasks SET
    status     = p_status,
    position   = v_new_pos,
    version    = version + 1,
    updated_by = p_actor_id,
    updated_at = now()
   WHERE id = p_task_id;

  -- Renormalize the destination column when the gap is exhausted (also keeps
  -- 'after' recomputes exact). Single-transaction piece of the same update.
  SELECT count(*) INTO v_count FROM project_tasks
   WHERE status = p_status AND archived_at IS NULL;
  IF v_count > 6 THEN
    -- Renormalize only when the narrowest neighbouring gap drops below 1e-6
    -- ('after' insertions use midpoints; this keeps exact integer ranks after
    -- repeated tight insertions).
    SELECT min(gap) INTO v_min_gap FROM (
      SELECT lead(position) OVER (ORDER BY position) - position AS gap
        FROM project_tasks
       WHERE status = p_status AND archived_at IS NULL
    ) g;
    IF v_min_gap IS NOT NULL AND v_min_gap < 1e-6 THEN
      WITH ordered AS (
        SELECT id, row_number() OVER (ORDER BY position) AS rn
          FROM project_tasks
         WHERE status = p_status AND archived_at IS NULL
         ORDER BY position
      )
      UPDATE project_tasks t
         SET position = o.rn
        FROM ordered o
       WHERE t.id = o.id AND t.status = p_status;
    END IF;
  END IF;

  RETURN 'ok';
END;
$$;

COMMENT ON FUNCTION project_task_move IS
  'Projects: atomic status move / reorder with optimistic-concurrency check on the moved row; canonical positions are computed from stored data so hidden (filtered) tasks are never scrambled.';
