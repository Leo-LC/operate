-- Tickets (receipts) Loyverse persistés par jour/store, version légère.
-- Motivation: comparer les tickets par type de paiement aux paiements du shift
-- (écart carte bleue etc.) sans re-fetch live Loyverse à chaque affichage.
-- Choix délibéré de ne PAS stocker les line_items (cf. 20260831000000 : 100-300
-- receipts/jour = MB) — seuls les en-têtes + paiements sont gardés (~300-500 o/reçu).
-- Alimenté par loyverse-sync (upsert à chaque run, delete+insert par store/date).

CREATE TABLE IF NOT EXISTS loyverse_receipts (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  account_key     TEXT         NOT NULL,
  store_id        TEXT         NOT NULL,
  location_id     UUID         REFERENCES locations(id) ON DELETE SET NULL,
  date            DATE         NOT NULL,
  receipt_number  TEXT         NOT NULL,
  -- HH:mm heure de Bangkok (recomputed at sync time)
  time            TEXT,
  -- SALE | REFUND | CANCELLED (cancelled_at gagne sur receipt_type)
  type            TEXT         NOT NULL DEFAULT 'SALE',
  -- Montant absolu du ticket (THB) ; les refunds sont comptés en négatif via le type
  total           NUMERIC(12,2) NOT NULL DEFAULT 0,
  -- [{ payment_type_id, name, type, money_amount }] — tel quel depuis Loyverse
  payments        JSONB        NOT NULL DEFAULT '[]'::jsonb,
  fetched_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
  CONSTRAINT loyverse_receipts_unique UNIQUE (account_key, store_id, date, receipt_number)
);

CREATE INDEX IF NOT EXISTS loyverse_receipts_date_idx ON loyverse_receipts(date DESC);
CREATE INDEX IF NOT EXISTS loyverse_receipts_store_date_idx ON loyverse_receipts(store_id, date DESC);
CREATE INDEX IF NOT EXISTS loyverse_receipts_account_date_idx ON loyverse_receipts(account_key, date DESC);
CREATE INDEX IF NOT EXISTS loyverse_receipts_location_idx ON loyverse_receipts(location_id, date DESC) WHERE location_id IS NOT NULL;

ALTER TABLE loyverse_receipts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "loyverse_receipts_owner_select" ON loyverse_receipts
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM users u
      WHERE u.id = auth.uid() AND u.global_role = 'owner'
    )
  );

COMMENT ON TABLE loyverse_receipts IS 'Tickets Loyverse (en-têtes + paiements, sans line_items) par jour/store (Bangkok). Alimenté par loyverse-sync. Rapprochement tickets vs paiements du shift.';
COMMENT ON COLUMN loyverse_receipts.payments IS 'Array jsonb des paiements du ticket: [{ payment_type_id, name, type, money_amount }].';
COMMENT ON COLUMN loyverse_receipts.type IS 'SALE | REFUND | CANCELLED (cancelled_at prioritaire sur receipt_type).';
