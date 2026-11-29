-- Top-level people : les boss et les associés (hors employés de shop).
-- Liés à plusieurs shops, plusieurs comptes en banque, documents (passeport…).
-- Sert de source de vérité pour la saisie des dépôts (onglet Coffre).
CREATE TABLE IF NOT EXISTS top_level_people (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID        NOT NULL REFERENCES organizations(id),
  name            TEXT        NOT NULL,
  role            TEXT        NOT NULL DEFAULT 'associé' CHECK (role IN ('boss', 'associé')),
  active          BOOLEAN     NOT NULL DEFAULT true,
  notes           TEXT,
  created_by      UUID        REFERENCES users(id),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT top_level_people_org_name_unique UNIQUE (organization_id, name)
);

CREATE TABLE IF NOT EXISTS top_level_people_shops (
  person_id   UUID NOT NULL REFERENCES top_level_people(id) ON DELETE CASCADE,
  location_id UUID NOT NULL REFERENCES locations(id),
  PRIMARY KEY (person_id, location_id)
);

CREATE TABLE IF NOT EXISTS top_level_people_bank_accounts (
  id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  person_id      UUID        NOT NULL REFERENCES top_level_people(id) ON DELETE CASCADE,
  bank           TEXT        NOT NULL,
  label          TEXT,
  account_number TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS top_level_people_shops_location_idx ON top_level_people_shops(location_id);
CREATE INDEX IF NOT EXISTS top_level_people_bank_person_idx ON top_level_people_bank_accounts(person_id);

ALTER TABLE top_level_people ENABLE ROW LEVEL SECURITY;
ALTER TABLE top_level_people_shops ENABLE ROW LEVEL SECURITY;
ALTER TABLE top_level_people_bank_accounts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "top_level_people_admin_select" ON top_level_people
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM users u
      WHERE u.id = auth.uid() AND u.global_role IN ('owner', 'admin')
    )
  );
CREATE POLICY "top_level_people_admin_insert" ON top_level_people
  FOR INSERT WITH CHECK (
    EXISTS (
      SELECT 1 FROM users u
      WHERE u.id = auth.uid() AND u.global_role IN ('owner', 'admin')
    )
  );
CREATE POLICY "top_level_people_admin_update" ON top_level_people
  FOR UPDATE USING (
    EXISTS (
      SELECT 1 FROM users u
      WHERE u.id = auth.uid() AND u.global_role IN ('owner', 'admin')
    )
  );
CREATE POLICY "top_level_people_admin_delete" ON top_level_people
  FOR DELETE USING (
    EXISTS (
      SELECT 1 FROM users u
      WHERE u.id = auth.uid() AND u.global_role IN ('owner', 'admin')
    )
  );

-- Les tables de liens suivent la table mère (lecture admin, écriture via API service-role).
CREATE POLICY "top_level_people_shops_admin_select" ON top_level_people_shops
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM users u
      WHERE u.id = auth.uid() AND u.global_role IN ('owner', 'admin')
    )
  );
CREATE POLICY "top_level_people_bank_admin_select" ON top_level_people_bank_accounts
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM users u
      WHERE u.id = auth.uid() AND u.global_role IN ('owner', 'admin')
    )
  );

-- Seed : les personnes connues du suivi des dépôts (bosses et associés).
INSERT INTO top_level_people (organization_id, name, role)
SELECT (SELECT id FROM organizations LIMIT 1), p.name, p.role
FROM (VALUES
  ('Chris', 'boss'),
  ('Lyes', 'boss'),
  ('Vincent', 'associé'),
  ('Guy', 'associé'),
  ('Greg', 'associé')
) AS p(name, role)
ON CONFLICT (organization_id, name) DO NOTHING;

-- Les dépôts pointent désormais vers une personne de la table.
ALTER TABLE boss_deposits ADD COLUMN IF NOT EXISTS person_id UUID REFERENCES top_level_people(id);

-- Backfill : crée les personnes manquantes (rôle associé par défaut) puis relie les dépôts.
DO $$
DECLARE
  org UUID;
BEGIN
  SELECT id INTO org FROM organizations LIMIT 1;
  INSERT INTO top_level_people (organization_id, name, role)
  SELECT org, d.person, 'associé'
  FROM (SELECT DISTINCT person FROM boss_deposits WHERE person IS NOT NULL) d
  ON CONFLICT (organization_id, name) DO NOTHING;
END $$;

UPDATE boss_deposits d
SET person_id = p.id
FROM top_level_people p
WHERE p.organization_id = d.organization_id AND p.name = d.person
  AND d.person_id IS NULL;

ALTER TABLE boss_deposits ALTER COLUMN person_id SET NOT NULL;
CREATE INDEX IF NOT EXISTS boss_deposits_person_idx ON boss_deposits(person_id);

-- Documents : réutilise la table employee_documents (bucket privé partagé),
-- les documents d'une personne portent person_id au lieu de employee_id.
ALTER TABLE employee_documents ADD COLUMN IF NOT EXISTS person_id UUID REFERENCES top_level_people(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS employee_documents_person_idx ON employee_documents(person_id);

COMMENT ON TABLE top_level_people IS 'Boss et associés (top level) — liés à des shops, plusieurs comptes en banque, documents. Source de la saisie des dépôts.';
