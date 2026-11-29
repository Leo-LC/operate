-- Dépôts versés sur les comptes des boss et associés (onglet Coffre de Direction).
-- Écriture : owner uniquement (POST /api/direction/deposits). Lecture : direction+.
CREATE TABLE IF NOT EXISTS boss_deposits (
  id              UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID          NOT NULL REFERENCES organizations(id),
  location_id     UUID          NOT NULL REFERENCES locations(id),
  entry_date      DATE          NOT NULL,
  person          TEXT          NOT NULL,
  bank            TEXT          NOT NULL,
  amount          NUMERIC(12,2) NOT NULL,
  comment         TEXT,
  created_by      UUID REFERENCES users(id),
  created_at      TIMESTAMPTZ   NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS boss_deposits_date_idx
  ON boss_deposits(entry_date DESC);
CREATE INDEX IF NOT EXISTS boss_deposits_location_date_idx
  ON boss_deposits(location_id, entry_date DESC);

ALTER TABLE boss_deposits ENABLE ROW LEVEL SECURITY;

CREATE POLICY "boss_deposits_direction_select" ON boss_deposits
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM users u
      WHERE u.id = auth.uid() AND u.global_role IN ('owner', 'admin', 'direction')
    )
  );

CREATE POLICY "boss_deposits_owner_insert" ON boss_deposits
  FOR INSERT WITH CHECK (
    EXISTS (
      SELECT 1 FROM users u
      WHERE u.id = auth.uid() AND u.global_role = 'owner'
    )
  );

CREATE POLICY "boss_deposits_owner_delete" ON boss_deposits
  FOR DELETE USING (
    EXISTS (
      SELECT 1 FROM users u
      WHERE u.id = auth.uid() AND u.global_role = 'owner'
    )
  );

COMMENT ON TABLE boss_deposits IS 'Dépôts versés sur les comptes des boss et associés (date, shop, personne, banque, montant, commentaire) — lecture direction/owner, saisie owner via routes API service-role.';
