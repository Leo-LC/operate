-- Simplification : un seul ajustement signé par opération.
-- Le couple delta_visible / delta_setaside (« mini-coffre ») est abandonné :
-- cacher de la trésorerie est simplement un delta négatif sur l'affiché
-- (officiellement 205k, on « retire » 200k de l'affichage). Les lignes de test
-- saisies avant simplification sont effacées — à re-saisir proprement ensuite.
DELETE FROM direction_cash_adjustments;

ALTER TABLE direction_cash_adjustments RENAME COLUMN delta_visible TO delta;
ALTER TABLE direction_cash_adjustments DROP COLUMN IF EXISTS delta_setaside;

COMMENT ON TABLE direction_cash_adjustments IS 'Ajustements owner du coffre affiché (Direction › Cash & Dépôts) : mouvements virtuels signés (delta) sans altérer les Google Sheets. Registre immuable.';
