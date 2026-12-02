-- Challenges : abandon des 3 périodes (P1 1–10 / P2 11–20 / P3 21–fin).
-- Une ligne par shop et par mois : entry_count / snacks_sold = totaux du mois,
-- recalculés à chaque sync (force=true) depuis loyverse_daily_snapshots.
-- Override manuel owner = total mensuel (PUT /api/challenges/entries).
-- Ordre : 1) appliquer cette migration  2) déployer le code (le cron quotidien
-- upserte sans `period` — l'ancien code échouerait sur la nouvelle clé).

-- 1) Fusionner les lignes P1/P2/P3 en un total mensuel.
--    SUM ignore les NULL ; tout-NULL → NULL (période jamais synchronisée).
CREATE TEMP TABLE challenge_counters_monthly AS
SELECT location_id, organization_id, month,
       SUM(entry_count) AS entry_count,
       SUM(snacks_sold) AS snacks_sold,
       MAX(synced_at) AS synced_at
FROM challenge_counters
GROUP BY location_id, organization_id, month;

ALTER TABLE challenge_counters DROP CONSTRAINT IF EXISTS challenge_counters_pkey;
DELETE FROM challenge_counters;

INSERT INTO challenge_counters (location_id, organization_id, month, entry_count, snacks_sold, synced_at)
SELECT location_id, organization_id, month, entry_count, snacks_sold, synced_at
FROM challenge_counters_monthly;

-- 2) Clé primaire mensuelle ; la colonne period disparaît.
--    La vue de compatibilité location_entries (2026-09, SELECT * sans usage code)
--    dépend de la colonne : drop, comme prévu par la migration 20260919.
DROP VIEW IF EXISTS location_entries;
ALTER TABLE challenge_counters DROP COLUMN IF EXISTS period;

ALTER TABLE challenge_counters
  ADD CONSTRAINT challenge_counters_pkey PRIMARY KEY (location_id, organization_id, month);

COMMENT ON TABLE challenge_counters IS 'Compteurs challenges mensuels (entry_count, snacks_sold). Source de vérité : Loyverse — recalcul du mois complet à chaque sync (force=true), override owner uniquement.';
