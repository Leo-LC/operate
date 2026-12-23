-- Bookings — the Operate booking workspace (phase 1: CRUD + UX, no external sync).
--
-- Model, deliberately small:
--   customers  shared customer reference keyed by normalized email. A booking
--              without an email exists without a customer row (guest fields
--              stay denormalized on the booking so it remains self-describing).
--   bookings   one row = one party. Times are stored as absolute instants
--              (`starts_at TIMESTAMPTZ` + `duration_minutes`); Bangkok is
--              UTC+7 with no DST so wall-clock display is lossless via
--              `src/lib/dates.ts`. Generated columns expose the Bangkok
--              calendar day and the computed end instant for cheap queries.
--
-- Integration metadata (Calendar event ids, email outbox state) is added by
-- later migrations when bidirectional sync and transactional email land.
--
-- Access: the app queries through the service-role server client and enforces
-- role + location scope at the API layer (same pattern as scheduling). RLS is
-- enabled with no policies so direct DB access stays service-role only —
-- these tables hold customer PII.

-- ─── 1. Shared customer reference ───────────────────────────────────────────

CREATE TABLE IF NOT EXISTS customers (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID        NOT NULL REFERENCES organizations(id),
  -- Raw email as captured (display only); `email_norm` is the dedup key.
  email           TEXT        NULL,
  email_norm      TEXT        NULL,
  display_name    TEXT        NOT NULL,
  phone           TEXT        NULL,
  -- Where the customer record was first captured.
  first_source    TEXT        NOT NULL DEFAULT 'booking'
                  CONSTRAINT customers_first_source_check
                  CHECK (first_source IN ('booking', 'on_site', 'website')),
  notes           TEXT        NULL,
  created_by      UUID        NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Canonical dedup: one customer per (organization, normalized email).
CREATE UNIQUE INDEX IF NOT EXISTS customers_org_email_norm_key
  ON customers (organization_id, lower(email_norm))
  WHERE email_norm IS NOT NULL;

CREATE INDEX IF NOT EXISTS customers_org_name_idx ON customers (organization_id, display_name);

-- ─── 2. Bookings ────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS bookings (
  id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  UUID        NOT NULL REFERENCES organizations(id),
  location_id      UUID        NOT NULL REFERENCES locations(id),
  customer_id      UUID        NULL REFERENCES customers(id) ON DELETE SET NULL,
  guest_name       TEXT        NOT NULL,
  guest_email      TEXT        NULL,
  party_size       INTEGER     NOT NULL DEFAULT 2
                   CONSTRAINT bookings_party_size_check CHECK (party_size >= 1),
  -- Absolute instant (Bangkok wall time entered by the user).
  starts_at        TIMESTAMPTZ NOT NULL,
  duration_minutes INTEGER     NOT NULL DEFAULT 30
                   CONSTRAINT bookings_duration_check CHECK (duration_minutes > 0),
  -- Conversation channel (capture context) — distinct from capture_source.
  channel          TEXT        NOT NULL DEFAULT 'other'
                   CONSTRAINT bookings_channel_check
                   CHECK (channel IN ('messenger', 'instagram', 'other')),
  -- How the booking entered Operate (form, calendar click, future import/sync).
  capture_source   TEXT        NOT NULL DEFAULT 'form'
                   CONSTRAINT bookings_capture_source_check
                   CHECK (capture_source IN ('form', 'calendar_click', 'calendar_import', 'calendar_edit')),
  origin           TEXT        NOT NULL DEFAULT 'operate'
                   CONSTRAINT bookings_origin_check
                   CHECK (origin IN ('operate', 'calendar_import', 'calendar_edit')),
  status           TEXT        NOT NULL DEFAULT 'confirmed'
                   CONSTRAINT bookings_status_check CHECK (status IN ('confirmed', 'cancelled')),
  cancelled_at     TIMESTAMPTZ NULL,
  notes            TEXT        NULL,
  created_by       UUID        NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Optimistic concurrency: mutations send the version they read.
  version          INTEGER     NOT NULL DEFAULT 1,
  -- Derived: Bangkok calendar day of the booking (cheap per-day queries).
  booking_date     DATE        GENERATED ALWAYS AS ((starts_at AT TIME ZONE 'Asia/Bangkok')::date) STORED,
  -- Derived: computed end instant from the editable duration.
  ends_at          TIMESTAMPTZ GENERATED ALWAYS AS (starts_at + make_interval(mins => duration_minutes)) STORED
);

CREATE INDEX IF NOT EXISTS bookings_org_location_date_idx
  ON bookings (organization_id, location_id, booking_date);
CREATE INDEX IF NOT EXISTS bookings_org_date_idx ON bookings (organization_id, booking_date);
CREATE INDEX IF NOT EXISTS bookings_customer_idx ON bookings (customer_id);

-- ─── 3. Row level security (service-role only; API enforces grants) ─────────

ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE bookings ENABLE ROW LEVEL SECURITY;
