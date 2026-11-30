-- Per-shop identity color (preset key from src/lib/shop-colors.ts, e.g.
-- "ocean", "sage"). Null = automatic default for the shop code. Values are
-- validated again by the API layer; the column stays plain text so a new
-- preset never needs a migration.
ALTER TABLE public.locations
  ADD COLUMN IF NOT EXISTS color TEXT;

-- Seed the canonical defaults so the DB matches DEFAULT_SHOP_COLORS.
-- Idempotent: only fills rows that have no color yet, never overwrites a
-- manually edited value.
UPDATE public.locations
SET color = CASE slug
  WHEN 'phangan'    THEN 'honey'
  WHEN 'ekkamai'    THEN 'ocean'
  WHEN 'samui'      THEN 'teal'
  WHEN 'silom'      THEN 'indigo'
  WHEN 'pattaya'    THEN 'terracotta'
  WHEN 'chiang-mai' THEN 'plum'
  WHEN 'laguna'     THEN 'sage'
  WHEN 'karon'      THEN 'rose'
END,
    updated_at = now()
WHERE color IS NULL
  AND slug IN ('phangan', 'ekkamai', 'samui', 'silom', 'pattaya', 'chiang-mai', 'laguna', 'karon');
