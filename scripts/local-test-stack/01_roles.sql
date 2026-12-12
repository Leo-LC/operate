-- ─────────────────────────────────────────────────────────────────────────────
-- TEST ONLY — local PostgREST stack setup for the Projects module (scratch DB).
-- Mirrors the hosted Supabase shape: per-request auth role via JWT claims and
-- an auth.uid() shim so the RLS policies can be exercised for real.
-- Usage:
--   psql -d operate_projects_test -v ON_ERROR_STOP=1 \
--     -f supabase/migrations/20261110120000_projects_module.sql \
--     -f scripts/local-test-stack/01_roles.sql \
--     -f scripts/test_projects_migration.sql \
--     -f scripts/local-test-stack/02_seed_test_accounts.sql
-- ─────────────────────────────────────────────────────────────────────────────

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN BYPASSRLS;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO anon;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO service_role, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO service_role, authenticated;

-- auth.uid() shim: reads the JWT sub claim the way Supabase exposes it.
-- PostgREST publishes the full claims under request.jwt.claims; on the hosted
-- project auth.uid() itself provides the sub — same effect here.
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
LANGUAGE sql STABLE
AS $$
  SELECT NULLIF(current_setting('request.jwt.claims', true)::jsonb->>'sub', '')::uuid
$$;
