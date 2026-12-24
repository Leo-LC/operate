-- Bookings V4 — UX contract from the 24 Dec blueprint.
--
-- Changes vs phase 1 (20261223100000):
--   bookings   stable human reference (`reference`, unique); channel enum
--              extended with `email` / `phone` (historical `other` preserved,
--              never rewritten); duration stays a column because imported
--              calendar events may differ, but native bookings are fixed at
--              30 minutes (enforced by the API, not a constraint).
--   customer_consents  explicit marketing consent per customer: only written
--              when the guest explicitly agrees; unchecked by default,
--              never inferred. Booking confirmations stay transactional and
--              separate from this.
--   location_bookings_settings  indicative per-shop capacity (nullable =
--              unknown). Advisory only — never hard-blocks.

-- ─── 1. Stable booking reference ────────────────────────────────────────────

ALTER TABLE bookings ADD COLUMN IF NOT EXISTS reference TEXT;
-- Backfill phase-1 rows so the NOT NULL + UNIQUE below apply cleanly.
DO $$
DECLARE
  b RECORD;
BEGIN
  FOR b IN SELECT id, starts_at, location_id FROM bookings WHERE reference IS NULL LOOP
    UPDATE bookings
      SET reference = upper(substr(replace(coalesce(
        (SELECT slug FROM locations l WHERE l.id = b.location_id), 'bk'), '-', ''), 1, 3))
        || '-' || to_char((starts_at AT TIME ZONE 'Asia/Bangkok'), 'YYMMDD')
        || '-' || upper(substr(md5(b.id::text), 1, 4))
      WHERE id = b.id;
  END LOOP;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS bookings_reference_key ON bookings (reference);
ALTER TABLE bookings ALTER COLUMN reference SET NOT NULL;

-- ─── 2. Channel enum: add email / phone (history keeps `other`) ─────────────

ALTER TABLE bookings DROP CONSTRAINT IF EXISTS bookings_channel_check;
ALTER TABLE bookings
  ADD CONSTRAINT bookings_channel_check
  CHECK (channel IN ('messenger', 'instagram', 'email', 'phone', 'other'));

-- ─── 3. Explicit marketing consent ──────────────────────────────────────────

CREATE TABLE IF NOT EXISTS customer_consents (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id  UUID        NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  channel      TEXT        NOT NULL DEFAULT 'email_marketing'
               CONSTRAINT customer_consents_channel_check
               CHECK (channel IN ('email_marketing')),
  status       TEXT        NOT NULL
               CONSTRAINT customer_consents_status_check
               CHECK (status IN ('granted', 'withdrawn', 'suppressed')),
  -- Provenance: where/how the consent was captured (booking form, …).
  evidence     JSONB       NULL,
  decided_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  withdrawn_at TIMESTAMPTZ NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS customer_consents_customer_idx ON customer_consents (customer_id);
-- At most one live consent per customer/channel; history is append-friendly
-- (older rows may be superseded).
CREATE UNIQUE INDEX IF NOT EXISTS customer_consents_live_key
  ON customer_consents (customer_id, channel)
  WHERE status = 'granted';

-- ─── 4. Indicative per-shop capacity (advisory only) ─────────────────────────

CREATE TABLE IF NOT EXISTS location_bookings_settings (
  location_id      UUID        PRIMARY KEY REFERENCES locations(id) ON DELETE CASCADE,
  -- Peak simultaneous booked visitors above which the UI warns. NULL = unknown.
  capacity_warning INTEGER     NULL
                   CONSTRAINT lbs_capacity_check CHECK (capacity_warning >= 1),
  updated_by       UUID        NULL REFERENCES users(id) ON DELETE SET NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE customer_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE location_bookings_settings ENABLE ROW LEVEL SECURITY;
