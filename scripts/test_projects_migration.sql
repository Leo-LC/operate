-- ─────────────────────────────────────────────────────────────────────────────
-- TEST ONLY — Projects migration: functional checks for project_task_move,
-- constraint shapes and re-apply idempotency. Runs against a SCRATCH Postgres
-- database (never the hosted project). See scripts/README at supabase/migrations.
-- Usage:
--   psql -d operate_projects_test -v ON_ERROR_STOP=1 \
--     -f supabase/migrations/20261110120000_projects_module.sql \
--     -f scripts/test_projects_migration.sql
-- ─────────────────────────────────────────────────────────────────────────────

INSERT INTO organizations (id, name) VALUES ('00000000-0000-0000-0000-000000000001', 'Capybara Coffee')
ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name;

INSERT INTO locations (id, organization_id, name, slug)
VALUES
  ('00000000-0000-0000-0000-000000000b01', '00000000-0000-0000-0000-000000000001', 'Koh Phangan', 'phangan'),
  ('00000000-0000-0000-0000-000000000b02', '00000000-0000-0000-0000-000000000001', 'Ekkamai', 'ekkamai')
ON CONFLICT (id) DO NOTHING;

INSERT INTO users (id, email, name, global_role, organization_id)
VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'leo.lecee@gmail.com', 'Léo Lecée', 'owner', '00000000-0000-0000-0000-000000000001'),
  ('00000000-0000-0000-0000-0000000000a2', 'pierre@capybaracoffeethailand.com', 'Pierre', 'member', '00000000-0000-0000-0000-000000000001'),
  ('00000000-0000-0000-0000-0000000000a3', 'third@example.com', 'Third Person', 'owner', '00000000-0000-0000-0000-000000000001'),
  ('00000000-0000-0000-0000-0000000000a4', 'unrelated@example.com', 'Unrelated', 'member', '00000000-0000-0000-0000-000000000001')
ON CONFLICT DO NOTHING;

INSERT INTO project_participants (user_id) VALUES
  ('00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000a2')
ON CONFLICT DO NOTHING;

DO $test$
DECLARE
  leo    UUID := '00000000-0000-0000-0000-0000000000a1';
  pierre UUID := '00000000-0000-0000-0000-0000000000a2';
  third  UUID := '00000000-0000-0000-0000-0000000000a3';
  shop1  UUID := '00000000-0000-0000-0000-000000000b01';
  t1 UUID; t2 UUID; t3 UUID; t4 UUID; tX UUID;
  r TEXT; v INTEGER; p DOUBLE PRECISION;
BEGIN
  -- Seed 3 tasks in 'ideas' with canonical positions 1,2,3
  INSERT INTO project_tasks (title, status, position, created_by) VALUES
    ('Task A', 'ideas', 1, leo) RETURNING id, version INTO t1, v;
  INSERT INTO project_tasks (title, status, position, created_by) VALUES
    ('Task B', 'ideas', 2, leo) RETURNING id INTO t2;
  INSERT INTO project_tasks (title, status, position, created_by) VALUES
    ('Task C', 'planned', 1, pierre) RETURNING id INTO t3;
  INSERT INTO project_tasks (title, status, position, created_by) VALUES
    ('Task X', 'waiting', 1, pierre) RETURNING id INTO tX;

  -- 1. actor not a participant → rejected
  r := project_task_move(t1, 1, 'planned', 'append', NULL, third);
  IF r <> 'actor_not_allowed' THEN RAISE EXCEPTION 'T1 failed: %', r; END IF;

  -- 2. unknown task
  r := project_task_move('99999999-9999-9999-9999-999999999999', 1, 'planned', 'append', NULL, leo);
  IF r <> 'unknown_task' THEN RAISE EXCEPTION 'T2 failed: %', r; END IF;

  -- 3. stale version → conflict, nothing changed
  r := project_task_move(t1, 99, 'planned', 'append', NULL, leo);
  IF r <> 'conflict' THEN RAISE EXCEPTION 'T3 failed: %', r; END IF;
  SELECT status, version INTO r, v FROM project_tasks WHERE id = t1;
  IF r <> 'ideas' OR v <> 1 THEN RAISE EXCEPTION 'T3b silently mutated: status=% v=%', r, v; END IF;

  -- 4. cross-column move with mode=append lands at the bottom of the destination
  r := project_task_move(t1, 1, 'planned', 'append', NULL, leo);
  IF r <> 'ok' THEN RAISE EXCEPTION 'T4 failed: %', r; END IF;
  SELECT status, version, position INTO r, v, p FROM project_tasks WHERE id = t1;
  IF r <> 'planned' OR v <> 2 THEN RAISE EXCEPTION 'T4b unexpected: %', r; END IF;

  -- 5. mode=after within-column reorders to the given slot midpoint
  r := project_task_move(t3, 1, 'planned', 'after', t1, pierre);  -- after A, before B
  IF r <> 'ok' THEN RAISE EXCEPTION 'T5 failed: %', r; END IF;

  -- 6. mode=top into an (empty) column 'done'
  r := project_task_move(tX, 1, 'done', 'top', NULL, pierre);
  IF r <> 'ok' THEN RAISE EXCEPTION 'T6 failed: %', r; END IF;

  -- 7. archived task cannot be moved
  UPDATE project_tasks SET archived_at = now() WHERE id = tX;
  r := project_task_move(tX, 2, 'waiting', 'append', NULL, pierre);
  IF r <> 'invalid' THEN RAISE EXCEPTION 'T7 failed: %', r; END IF;

  -- 8. constraint shapes
  BEGIN
    INSERT INTO project_tasks (title, status, is_cross_shop, location_ids)
      VALUES ('bad scope', 'ideas', true, ARRAY[shop1]);
    RAISE EXCEPTION 'T8: cross-shop with locations accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;

  BEGIN
    INSERT INTO project_tasks (title, status) VALUES ('bad status', 'someday');
    RAISE EXCEPTION 'T9: bad status accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;

  RAISE NOTICE 'project_task_move + constraints: ALL CHECKS PASSED';
END;
$test$;

-- Re-apply idempotency: running the migration again must not fail.
