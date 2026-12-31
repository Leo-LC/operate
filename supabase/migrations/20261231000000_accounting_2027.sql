-- Accounting 2027: rename daily_entries + loyverse snapshot columns to match the
-- "Accounting Master 2027" sheet labels, add the new 2027 columns, and backfill
-- the merged bank-expenses column. Legacy columns (exp_makro_bank, exp_other_bank,
-- exp_boss_fees_cash) are kept — 2026 history lives there; they are simply no
-- longer written going forward.
-- Idempotent: every step checks information_schema first.

DO $$
DECLARE
  t text;
BEGIN
  -- ── daily_entries: renames (2026 naming → 2027 sheet naming) ──
  FOR t IN SELECT unnest(ARRAY[
    'sales_drinks_net:sales_drinks_ttc',
    'sales_ticket_net:sales_ticket_ttc',
    'sales_snack_net:sales_snack_ttc',
    'sales_goodies_net:sales_merchandise_ttc',
    'vat_7:vat_amount',
    'payment_scan:payment_qr',
    'exp_staff_food_cash:exp_staff_meals_cash',
    'exp_drinks_cash:exp_fnb_cash',
    'exp_goodies_cash:exp_merchandise_cash',
    'exp_animals_cash:exp_animal_care_cash',
    'exp_supply_cash:exp_supplies_maintenance_cash',
    'hr_accompte_cash:hr_advance_cash',
    'cash_to_boss:cash_deposits'
  ]) LOOP
    IF EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_name = 'daily_entries' AND column_name = split_part(t, ':', 1)) THEN
      EXECUTE format('ALTER TABLE daily_entries RENAME COLUMN %I TO %I',
                     split_part(t, ':', 1), split_part(t, ':', 2));
    END IF;
  END LOOP;

  -- ── daily_entries: new 2027 columns ──
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'daily_entries' AND column_name = 'exp_bank_expenses') THEN
    ALTER TABLE daily_entries ADD COLUMN exp_bank_expenses NUMERIC(12,2) NOT NULL DEFAULT 0;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'daily_entries' AND column_name = 'hr_challenge_bank') THEN
    ALTER TABLE daily_entries ADD COLUMN hr_challenge_bank NUMERIC(12,2) NOT NULL DEFAULT 0;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'daily_entries' AND column_name = 'hr_service_charge_bank') THEN
    ALTER TABLE daily_entries ADD COLUMN hr_service_charge_bank NUMERIC(12,2) NOT NULL DEFAULT 0;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'daily_entries' AND column_name = 'hr_advance_bank') THEN
    ALTER TABLE daily_entries ADD COLUMN hr_advance_bank NUMERIC(12,2) NOT NULL DEFAULT 0;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'daily_entries' AND column_name = 'actual_safe_balance') THEN
    ALTER TABLE daily_entries ADD COLUMN actual_safe_balance NUMERIC(12,2) NOT NULL DEFAULT 0;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'daily_entries' AND column_name = 'safe_adjustment') THEN
    ALTER TABLE daily_entries ADD COLUMN safe_adjustment NUMERIC(12,2) NOT NULL DEFAULT 0;
  END IF;

  -- "Bank Expenses" 2027 = the two legacy 2026 bank columns merged
  UPDATE daily_entries SET exp_bank_expenses = COALESCE(exp_makro_bank, 0) + COALESCE(exp_other_bank, 0)
  WHERE exp_bank_expenses = 0 AND (COALESCE(exp_makro_bank, 0) <> 0 OR COALESCE(exp_other_bank, 0) <> 0);

  -- ── loyverse_daily_snapshots: same renames (single vocabulary) ──
  FOR t IN SELECT unnest(ARRAY[
    'sales_drinks_net:sales_drinks_ttc',
    'sales_ticket_net:sales_ticket_ttc',
    'sales_snack_net:sales_snack_ttc',
    'sales_goodies_net:sales_merchandise_ttc',
    'vat_7:vat_amount',
    'payment_scan:payment_qr'
  ]) LOOP
    IF EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_name = 'loyverse_daily_snapshots' AND column_name = split_part(t, ':', 1)) THEN
      EXECUTE format('ALTER TABLE loyverse_daily_snapshots RENAME COLUMN %I TO %I',
                     split_part(t, ':', 1), split_part(t, ':', 2));
    END IF;
  END LOOP;
END $$;
