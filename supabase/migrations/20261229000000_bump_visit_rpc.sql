-- Single round-trip visit bump for /api/activity/track.
--
-- The route used to do read-modify-write on module_visits AND page_visits
-- (select + update/insert = up to 4 queries per client-side navigation, plus a
-- users lookup). One RPC call replaces all of it: INSERT … ON CONFLICT DO
-- UPDATE bumps visit_count/last_seen_at, inserts the first row of the day
-- otherwise.
--
-- Executed by the service-role client only (server route); no exposure to
-- anon/authenticated.

CREATE OR REPLACE FUNCTION public.bump_visit(
  p_user_id uuid,
  p_module_key text,
  p_page_key text DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  INSERT INTO module_visits (user_id, module_key, visited_on)
  VALUES (p_user_id, p_module_key, (now() AT TIME ZONE 'Asia/Bangkok')::date)
  ON CONFLICT (user_id, module_key, visited_on)
  DO UPDATE SET last_seen_at = now(), visit_count = module_visits.visit_count + 1;

  IF p_page_key IS NOT NULL THEN
    INSERT INTO page_visits (user_id, module_key, page_key, visited_on)
    VALUES (p_user_id, p_module_key, p_page_key, (now() AT TIME ZONE 'Asia/Bangkok')::date)
    ON CONFLICT (user_id, module_key, page_key, visited_on)
    DO UPDATE SET last_seen_at = now(), visit_count = page_visits.visit_count + 1;
  END IF;
END;
$$;

-- Server route only (service-role). Same grant shape as reviews_cache_stats.
REVOKE ALL ON FUNCTION public.bump_visit(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bump_visit(uuid, text, text) TO service_role;

COMMENT ON FUNCTION public.bump_visit(uuid, text, text) IS
  'Per-navigation visit rollup for /api/activity/track: one round trip bumps module_visits (and page_visits when p_page_key is set) instead of the route''s read-modify-write (Disk IO).';
