import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getSupabaseServerClient } from "@/lib/supabase-server";

const KNOWN_MODULES = new Set([
  "reviews",
  "challenges",
  "documents",
  "animals",
  "schedules",
  "accounting",
  "reports",
  "contacts",
  "attendance",
  "payments",
  "admin",
  "wiki",
  "brand",
  "loyverse",
  "loyverse_preview",
  "direction",
  "treasury",
  "loyverse-sandbox",
  "customer-insights",
  "projects",
]);

function bangkokDate(): string {
  // YYYY-MM-DD in Asia/Bangkok so "today" matches shop time, not UTC.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user) return Response.json({ ok: false }, { status: 401 });

  let moduleKey: string | null = null;
  let pageKey: string | null = null;
  try {
    const body = (await request.json()) as { module_key?: unknown; page_key?: unknown };
    if (typeof body.module_key === "string") moduleKey = body.module_key;
    // Optional sub-page granularity (direction tab, second URL segment, …).
    if (typeof body.page_key === "string" && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(body.page_key)) {
      pageKey = body.page_key;
    }
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (!moduleKey || !KNOWN_MODULES.has(moduleKey)) {
    // Unknown paths (e.g. /home) are simply not tracked — not an error.
    return Response.json({ ok: true, tracked: false });
  }

  const supabase = getSupabaseServerClient();
  let userId = session.user.userId ?? null;
  if (!userId && session.user.email) {
    const { data } = await supabase
      .from("users")
      .select("id")
      .eq("email", session.user.email.toLowerCase())
      .single();
    userId = (data as { id?: string } | null)?.id ?? null;
  }
  if (!userId) return Response.json({ ok: true, tracked: false });

  // One round trip: bump module_visits (and page_visits when a sub-page is
  // given) atomically. The old read-modify-write cost up to 4 queries per
  // client-side navigation (Disk IO). The legacy path stays as a fallback for
  // databases not yet migrated to `bump_visit` (20261229000000).
  const { error: rpcError } = await supabase.rpc("bump_visit", {
    p_user_id: userId,
    p_module_key: moduleKey,
    p_page_key: pageKey,
  });
  if (!rpcError) return Response.json({ ok: true, tracked: true });

  const visitedOn = bangkokDate();

  // One row per (user, module, day): insert, otherwise bump last_seen_at + counter.
  const { data: existing } = await supabase
    .from("module_visits")
    .select("id, visit_count")
    .eq("user_id", userId)
    .eq("module_key", moduleKey)
    .eq("visited_on", visitedOn)
    .maybeSingle();

  if (existing) {
    const row = existing as { id: string; visit_count: number };
    await supabase
      .from("module_visits")
      .update({
        last_seen_at: new Date().toISOString(),
        visit_count: (row.visit_count ?? 1) + 1,
      })
      .eq("id", row.id);
  } else {
    await supabase.from("module_visits").insert({
      user_id: userId,
      module_key: moduleKey,
      visited_on: visitedOn,
    });
  }

  // Sub-page rollup (direction tabs, second URL segment, …): same one-row-per-day
  // pattern on (user, module, page, day).
  if (pageKey) {
    const { data: existingPage } = await supabase
      .from("page_visits")
      .select("id, visit_count")
      .eq("user_id", userId)
      .eq("module_key", moduleKey)
      .eq("page_key", pageKey)
      .eq("visited_on", visitedOn)
      .maybeSingle();

    if (existingPage) {
      const row = existingPage as { id: string; visit_count: number };
      await supabase
        .from("page_visits")
        .update({
          last_seen_at: new Date().toISOString(),
          visit_count: (row.visit_count ?? 1) + 1,
        })
        .eq("id", row.id);
    } else {
      await supabase.from("page_visits").insert({
        user_id: userId,
        module_key: moduleKey,
        page_key: pageKey,
        visited_on: visitedOn,
      });
    }
  }

  return Response.json({ ok: true, tracked: true });
}
