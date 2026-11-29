-- Entrées & Drinks : une génération = un instantané immuable.
-- On n'écrase plus une période existante : chaque génération (sync + save)
-- crée ses propres lignes, horodatées par generated_at. Deux générations le
-- même jour (14h07, 18h12…) coexistent et permettent de suivre la progression.

ALTER TABLE loyverse_drinks_reports
  DROP CONSTRAINT IF EXISTS loyverse_drinks_reports_unique;

ALTER TABLE loyverse_drinks_reports
  ADD COLUMN IF NOT EXISTS generated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- Les lignes éventuellement existantes (créées avant ce changement) sont
-- horodatées à leur updated_at pour garder un ordre cohérent.
UPDATE loyverse_drinks_reports SET generated_at = updated_at;

CREATE INDEX IF NOT EXISTS loyverse_drinks_reports_generated_idx
  ON loyverse_drinks_reports(generated_at DESC);

COMMENT ON TABLE loyverse_drinks_reports IS 'Historique immuable des générations Entrées & Drinks : une génération (instantané owner-only) crée un jeu de lignes par shop, jamais mis à jour ensuite. Groupées par generated_at.';
