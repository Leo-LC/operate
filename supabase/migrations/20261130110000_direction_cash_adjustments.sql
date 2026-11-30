-- Direction › Cash & Dépôts — ajustements owner du montant de coffre affiché.
--
-- Registre immuable (audit) : chaque opération owner ajoute une ligne, on ne
-- modifie ni ne supprime. Les sommes pilotent l'affichage :
--   affiché     = cash_safe (sheets) + Σ delta_visible − Σ delta_setaside
--   mini-coffre = Σ delta_setaside  (argent réellement dans le coffre mais
--                                    mis de côté, invisible pour la direction)
-- Kinds couverts par (delta_visible, delta_setaside) :
--   mettre de côté   (−X, +X)   réintégrer (+X, −X)   ajustement direct (±X, 0)
CREATE TABLE IF NOT EXISTS direction_cash_adjustments (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID        NOT NULL REFERENCES organizations(id),
  location_id     UUID        NOT NULL REFERENCES locations(id),
  delta_visible   NUMERIC     NOT NULL DEFAULT 0,
  delta_setaside  NUMERIC     NOT NULL DEFAULT 0,
  comment         TEXT,
  created_by      TEXT        NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS direction_cash_adjustments_location_idx
  ON direction_cash_adjustments(location_id, created_at DESC);

ALTER TABLE direction_cash_adjustments ENABLE ROW LEVEL SECURITY;

-- Lecture owner only (le montant mis de côté ne doit pas fuiter) : les
-- lectures/écritures applicatives passent par la clé service-role, qui
-- contourne la RLS.
CREATE POLICY "direction_cash_adjustments_owner_select" ON direction_cash_adjustments
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM users u
      WHERE u.id = auth.uid() AND u.global_role = 'owner'
    )
  );

COMMENT ON TABLE direction_cash_adjustments IS 'Ajustements owner du coffre affiché (Direction › Cash & Dépôts) : mini-coffre « mis de côté » et corrections du montant affiché. Registre immuable.';
