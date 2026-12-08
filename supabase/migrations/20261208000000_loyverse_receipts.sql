-- Détail des reçus Loyverse pour l'onglet "Price Check" : chaque ticket est
-- comparé à ses options de prix POS ("FULL PRICE(no drink)" / "DISCOUNT(buy
-- drink)"). `loyverse_receipts` (en-têtes + paiements, sans line_items) existe
-- déjà — on ne change que son contenu : on ajoute les métadonnées nécessaires
-- à l'audit (cancelled_at / receipt_date / employee_id). Les lignes du ticket
-- vivent dans une table enfant séparée, une ligne = un item, avec la variante
-- POS projetée. Conserve SALE, REFUND et annulés (cancelled_at) : le moteur
-- d'audit décide. Upsert sur (account_key, store_id, date, receipt_number,
-- line_index) : un reçu annulé plus tard est mis à jour lors du re-sync du
-- jour ; les anciennes lignes du ticket sont purgées avant réinsertion
-- (changement d'items au re-sync ne laisse jamais de lignes orphelines).

ALTER TABLE loyverse_receipts ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;
ALTER TABLE loyverse_receipts ADD COLUMN IF NOT EXISTS receipt_date TIMESTAMPTZ;
ALTER TABLE loyverse_receipts ADD COLUMN IF NOT EXISTS employee_id TEXT;

CREATE TABLE IF NOT EXISTS loyverse_receipt_items (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_key    TEXT NOT NULL,
  store_id       TEXT NOT NULL,
  date           DATE NOT NULL,
  receipt_number TEXT NOT NULL,
  line_index     INTEGER NOT NULL,
  item_id        TEXT,
  item_name      TEXT NOT NULL DEFAULT '',
  -- Variante POS — "FULL PRICE(no drink)" / "DISCOUNT(buy drink)" sur les tickets.
  variant_name   TEXT,
  quantity       NUMERIC NOT NULL DEFAULT 0,
  unit_price     NUMERIC NOT NULL DEFAULT 0,
  total_money    NUMERIC NOT NULL DEFAULT 0,
  fetched_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT loyverse_receipt_items_uniq
    UNIQUE (account_key, store_id, date, receipt_number, line_index)
);

CREATE INDEX IF NOT EXISTS loyverse_receipt_items_receipt_idx
  ON loyverse_receipt_items (account_key, store_id, date, receipt_number);

CREATE INDEX IF NOT EXISTS loyverse_receipt_items_date_idx
  ON loyverse_receipt_items (date);

CREATE INDEX IF NOT EXISTS loyverse_receipt_items_variant_idx
  ON loyverse_receipt_items (date, variant_name)
  WHERE variant_name IS NOT NULL;

ALTER TABLE loyverse_receipt_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY "loyverse_receipt_items_owner_select" ON loyverse_receipt_items
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM users u
      WHERE u.id = auth.uid() AND u.global_role = 'owner'
    )
  );

COMMENT ON TABLE loyverse_receipt_items IS 'Lignes de reçus Loyverse stockées au sync (projection légère) — audit prix FULL/DISCOUNT par ticket (onglet Price Check).';
COMMENT ON COLUMN loyverse_receipt_items.variant_name IS 'Variante POS de l article — FULL PRICE(no drink) / DISCOUNT(buy drink) sur les tickets.';
