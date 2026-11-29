-- Titulaire du compte en banque (holder name) pour les top-level people.
ALTER TABLE top_level_people_bank_accounts ADD COLUMN IF NOT EXISTS holder_name TEXT;

-- Backfill : reprend les infos existantes des employés du même nom (Greg, Lyes,
-- Chris, Guy) — shops liés + compte en banque avec le titulaire — puis les
-- retire de la List (soft-delete, même effet que « Delete » : deleted_at + active=false).
DO $$
DECLARE
  org UUID;
  person_row RECORD;
  employee_row RECORD;
BEGIN
  SELECT id INTO org FROM organizations LIMIT 1;

  FOR person_row IN
    SELECT id, name FROM top_level_people
    WHERE organization_id = org AND active = true
      AND name ILIKE ANY (ARRAY['greg', 'lyes', 'chris', 'guy', 'vincent'])
  LOOP
    SELECT e.id, e.bank_name, e.bank_account_number, e.bank_account_name
      INTO employee_row
      FROM employees e
      WHERE e.organization_id = org
        AND lower(e.first_name) = lower(person_row.name)
        AND e.deleted_at IS NULL
      LIMIT 1;

    CONTINUE WHEN employee_row.id IS NULL;

    -- Compte en banque (une seule fois — idempotence par la présence d'un compte existant).
    IF employee_row.bank_name IS NOT NULL AND employee_row.bank_name <> ''
       AND NOT EXISTS (
         SELECT 1 FROM top_level_people_bank_accounts b WHERE b.person_id = person_row.id
       ) THEN
      INSERT INTO top_level_people_bank_accounts (person_id, bank, label, account_number, holder_name)
      VALUES (
        person_row.id,
        employee_row.bank_name,
        NULL,
        employee_row.bank_account_number,
        employee_row.bank_account_name
      );
    END IF;

    -- Shops liés (copie des affectations employé non couvertes).
    INSERT INTO top_level_people_shops (person_id, location_id)
    SELECT person_row.id, el.location_id
    FROM employee_locations el
    WHERE el.employee_id = employee_row.id
    ON CONFLICT (person_id, location_id) DO NOTHING;

    -- Retrait de la List : soft-delete (invisible partout où deleted_at IS NULL).
    UPDATE employees
    SET deleted_at = now(), active = false, updated_at = now()
    WHERE id = employee_row.id AND deleted_at IS NULL;
  END LOOP;
END $$;

COMMENT ON COLUMN top_level_people_bank_accounts.holder_name IS 'Titulaire du compte en banque (nom légal).';
