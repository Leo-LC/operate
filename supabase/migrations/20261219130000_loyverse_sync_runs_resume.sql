-- Loyverse sync runs: resumable, single-flight, observable.
--
-- Production logs showed 14 consecutive POST /api/loyverse/sync timing out at
-- 300s with overlapping executions: no DB-level single-flight (the in-memory
-- lock in challenges sync-all does not span lambdas), no heartbeat (a killed
-- lambda left rows in 'running' forever), and no progress feedback (users kept
-- re-clicking, piling up duplicate runs that fought each other for the
-- Loyverse rate limit).
--
-- Model: one run row = one resumable job. The runner works within a wall-time
-- budget, flushes heartbeat + progress + done task keys periodically, and
-- returns 'interrupted' when the budget is hit. The client re-POSTs with
-- resume=<run_id> to continue: done tasks are skipped via done_keys, so every
-- pass makes forward progress regardless of force/backfill.

ALTER TABLE loyverse_sync_runs
  DROP CONSTRAINT IF EXISTS loyverse_sync_runs_status_check;

ALTER TABLE loyverse_sync_runs
  ADD CONSTRAINT loyverse_sync_runs_status_check
  CHECK (status IN ('running', 'completed', 'failed', 'interrupted'));

ALTER TABLE loyverse_sync_runs
  ADD COLUMN IF NOT EXISTS heartbeat_at TIMESTAMPTZ,
  -- Original request (dates/days/backfill/force) — a resume replays it.
  ADD COLUMN IF NOT EXISTS params JSONB NOT NULL DEFAULT '{}'::jsonb,
  -- Task keys ("account|store|date") already processed, across all passes.
  ADD COLUMN IF NOT EXISTS done_keys JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS total_tasks INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS done_tasks INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS error_tasks INTEGER NOT NULL DEFAULT 0,
  -- Live per-account progress for the UI ({accounts: [...], done_tasks, total_tasks}).
  ADD COLUMN IF NOT EXISTS progress JSONB NOT NULL DEFAULT '{}'::jsonb;

-- Single-flight: at most ONE 'running' row at a time, enforced by the DB even
-- when two lambdas race to claim. The claim insert fails -> caller reads the
-- active run and returns 409 instead of duplicating the work.
CREATE UNIQUE INDEX IF NOT EXISTS loyverse_sync_runs_single_running
  ON loyverse_sync_runs ((1))
  WHERE status = 'running';

CREATE INDEX IF NOT EXISTS loyverse_sync_runs_status_idx
  ON loyverse_sync_runs(status);
