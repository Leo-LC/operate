-- 2027 sheets: point each shop's location at its new "Accounting Master 2027"
-- spreadsheet. RUN ONLY WHEN THE 2027 SHEET IDS ARE PROVIDED (edit the UPDATE
-- below). Keeps the 2026 sheet id in google_sheet_id_2026 for instant rollback.
-- The org's Google account must have edit access to each new sheet.

ALTER TABLE locations ADD COLUMN IF NOT EXISTS google_sheet_id_2026 TEXT;

-- TODO(user): fill each id from the duplicated 2027 masters, then run:
-- UPDATE locations SET google_sheet_id_2026 = google_sheet_id,
--                      google_sheet_id = '<2027-ID>'
-- WHERE name = 'Ekkamai';
-- (repeat per shop: Ekkamai, Samui, Phangan, Silom, Pattaya, Chiang Mai, Karon —
--  verify exact location names with: SELECT name, google_sheet_id FROM locations;)
