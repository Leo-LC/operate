-- Projects: the "Idée / Projet" column + the free-form canvas document.
-- Additive: no data is rewritten, existing cards keep their status and start
-- with an empty document.

-- 1. Widen the status CHECK to include 'idea' (first column of the board).
ALTER TABLE project_cards
  DROP CONSTRAINT project_cards_status_check;
ALTER TABLE project_cards
  ADD CONSTRAINT project_cards_status_check
  CHECK (status IN ('idea', 'todo', 'doing', 'paused', 'done'));

-- 2. Free-form canvas: one BlockNote JSON document per card (peek body).
ALTER TABLE project_cards
  ADD COLUMN content JSONB NOT NULL DEFAULT '[]';
