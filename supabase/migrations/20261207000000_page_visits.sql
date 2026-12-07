-- Page-level visit rollup: one row per (user, module, page, day).
-- Extends module_visits with sub-page granularity — most importantly the
-- direction tabs (loyverse, coffre, overview, …) which are client-side state
-- and never appear in the URL. Powers the per-user detail panel in
-- Admin › Activity.
CREATE TABLE IF NOT EXISTS page_visits (
  id            UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID         REFERENCES users(id) ON DELETE SET NULL,
  module_key    TEXT         NOT NULL,
  page_key      TEXT         NOT NULL,
  visited_on    DATE         NOT NULL DEFAULT CURRENT_DATE,
  first_seen_at TIMESTAMPTZ  NOT NULL DEFAULT now(),
  last_seen_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
  visit_count   INT          NOT NULL DEFAULT 1,
  CONSTRAINT page_visits_unique UNIQUE (user_id, module_key, page_key, visited_on)
);
CREATE INDEX IF NOT EXISTS page_visits_visited_on_idx ON page_visits(visited_on DESC);
CREATE INDEX IF NOT EXISTS page_visits_user_idx ON page_visits(user_id);
ALTER TABLE page_visits ENABLE ROW LEVEL SECURITY;
