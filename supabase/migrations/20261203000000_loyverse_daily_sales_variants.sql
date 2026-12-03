-- Détail par modèle (variant Loyverse), par article et par jour (onglet Analyse).
-- Un parent ("Tshirt Adult") vendu sous plusieurs variant_name ("GTA White 800",
-- "ONE LINE SHIRT"…) est aujourd'hui agressé sous une seule ligne de
-- sales_by_item. On ajoute une colonne variants_by_item :
-- { [item_name]: [{ v, q, m }] } — v = variant_name tel que tapé, q = unités
-- (signé, REFUND inclus), m = total (signé), trié par m desc. Rétro-compatible :
-- les autres lecteurs de sales_by_item ne lisent pas cette colonne.

ALTER TABLE loyverse_daily_sales
  ADD COLUMN IF NOT EXISTS variants_by_item JSONB NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN loyverse_daily_sales.variants_by_item IS 'Detail par variant (modele) : { item_name: [{ v, q, m }] tri par m desc}, derive des variant_name des receipts au sync (absent pour l historique precedent le backfill des 30 derniers jours);';
