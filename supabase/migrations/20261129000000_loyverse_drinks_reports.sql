-- Historique des exports "Entrées & Drinks" (module Loyverse, owner-only).
-- Une ligne par (période, shop) : regénérer la même période met à jour les
-- compteurs au lieu de dupliquer (les resyncs rafraîchissent les nombres).
-- created_by = email de l'owner qui a généré, traçabilité seulement.

CREATE TABLE IF NOT EXISTS loyverse_drinks_reports (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  period_start DATE        NOT NULL,
  period_end   DATE        NOT NULL,
  shop         TEXT        NOT NULL,
  entries      INTEGER     NOT NULL DEFAULT 0,
  drinks       INTEGER     NOT NULL DEFAULT 0,
  created_by   TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT loyverse_drinks_reports_unique UNIQUE (period_start, period_end, shop),
  CONSTRAINT loyverse_drinks_reports_period_check CHECK (period_start <= period_end),
  CONSTRAINT loyverse_drinks_reports_counts_check CHECK (entries >= 0 AND drinks >= 0)
);

CREATE INDEX IF NOT EXISTS loyverse_drinks_reports_period_idx
  ON loyverse_drinks_reports(period_end DESC, period_start DESC);

ALTER TABLE loyverse_drinks_reports ENABLE ROW LEVEL SECURITY;

CREATE POLICY "loyverse_drinks_reports_owner_select" ON loyverse_drinks_reports
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM users u
      WHERE u.id = auth.uid() AND u.global_role = 'owner'
    )
  );

CREATE POLICY "loyverse_drinks_reports_owner_insert" ON loyverse_drinks_reports
  FOR INSERT WITH CHECK (
    EXISTS (
      SELECT 1 FROM users u
      WHERE u.id = auth.uid() AND u.global_role = 'owner'
    )
  );

CREATE POLICY "loyverse_drinks_reports_owner_update" ON loyverse_drinks_reports
  FOR UPDATE USING (
    EXISTS (
      SELECT 1 FROM users u
      WHERE u.id = auth.uid() AND u.global_role = 'owner'
    )
  );

CREATE POLICY "loyverse_drinks_reports_owner_delete" ON loyverse_drinks_reports
  FOR DELETE USING (
    EXISTS (
      SELECT 1 FROM users u
      WHERE u.id = auth.uid() AND u.global_role = 'owner'
    )
  );

COMMENT ON TABLE loyverse_drinks_reports IS 'Historique des exports Entrées & Drinks par (période, shop) — owner-only via RLS + routes API service-role. Regénérer une période upsert les compteurs.';
