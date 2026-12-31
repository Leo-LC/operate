import { isLoyverseConfiguredAsync } from "@/lib/loyverse/accounts-server";
import { errorMessage } from "@/lib/utils";
import { requireLoyverseAccess } from "@/modules/loyverse/lib/guard";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import { withServerCache } from "@/lib/server-cache";

/**
 * Hourly buckets for MANY stores in one call — replaces the N per-shop
 * requests the dashboard used to fire on every load (N Supabase round-trips).
 *
 * Same contract as /api/loyverse/hourly, times N: one query on
 * loyverse_receipts (written by the sync, no live Loyverse fetch) with
 * `in (store_ids)` + `in (dates)`, aggregated per store.
 *
 * GET ?date=YYYY-MM-DD | ?from=..&to=.. & store_ids=a,b,c
 * → { stores: [{ store_id, hourly: [{ hour, revenue, count }] }] }
 */

const HOURLY_CACHE_TTL_MS = 60_000;
const OPEN_FROM = 9;
const OPEN_TO = 21;

export async function GET(request: Request) {
  const guard = await requireLoyverseAccess();
  if (!guard.ok) return guard.response;
  if (!(await isLoyverseConfiguredAsync())) return Response.json({ error: "Not configured" }, { status: 503 });

  const url = new URL(request.url);
  const date = url.searchParams.get("date");
  const fromParam = url.searchParams.get("from");
  const toParam = url.searchParams.get("to");
  const storeIdsParam = url.searchParams.get("store_ids") ?? "";

  const storeIds = Array.from(
    new Set(
      storeIdsParam
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  );
  if (storeIds.length === 0) return Response.json({ error: "store_ids required" }, { status: 400 });
  if (storeIds.length > 40) return Response.json({ error: "Too many store_ids (max 40)" }, { status: 400 });

  // Same date parsing as /hourly (shared semantics, kept local to stay a leaf route).
  let dates: string[];
  if (fromParam || toParam) {
    const from = fromParam ?? toParam!;
    const to = toParam ?? fromParam!;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
      return Response.json({ error: "from/to must be YYYY-MM-DD" }, { status: 400 });
    }
    if (from > to) return Response.json({ error: "from must be <= to" }, { status: 400 });
    dates = [];
    const cur = new Date(from + "T00:00:00Z");
    const endD = new Date(to + "T00:00:00Z");
    while (cur <= endD && dates.length < 31) {
      dates.push(cur.toISOString().slice(0, 10));
      cur.setUTCDate(cur.getUTCDate() + 1);
    }
  } else if (date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return Response.json({ error: "date must be YYYY-MM-DD" }, { status: 400 });
    dates = [date];
  } else {
    return Response.json({ error: "date or from/to required" }, { status: 400 });
  }

  // Enforce location scope: restricted users only see their assigned shops.
  const supabase = getSupabaseServerClient();
  if (guard.allowedLocationIds !== null) {
    if (guard.allowedLocationIds.length === 0) return Response.json({ error: "Forbidden" }, { status: 403 });
    const { data: locRows } = await supabase
      .from("locations")
      .select("id, loyverse_store_id")
      .in("loyverse_store_id", storeIds);
    const allowed = new Set(
      ((locRows ?? []) as Array<{ id: string; loyverse_store_id: string | null }>)
        .filter((row) => row.loyverse_store_id && guard.allowedLocationIds!.includes(row.id))
        .map((row) => row.loyverse_store_id as string),
    );
    if (!storeIds.every((id) => allowed.has(id))) {
      return Response.json({ error: "Forbidden" }, { status: 403 });
    }
  }

  try {
    const stores = await withServerCache(
      `loyverse:hourly-batch:${storeIds.slice().sort().join(",")}:${dates.join(",")}`,
      HOURLY_CACHE_TTL_MS,
      async () => {
        const { data: rows, error } = await supabase
          .from("loyverse_receipts")
          .select("store_id, time, total, type")
          .in("store_id", storeIds)
          .in("date", dates);
        if (error) throw error;

        const byStore = new Map<string, Map<number, { revenue: number; count: number }>>();
        for (const id of storeIds) {
          const byHour = new Map<number, { revenue: number; count: number }>();
          for (let h = OPEN_FROM; h <= OPEN_TO; h++) byHour.set(h, { revenue: 0, count: 0 });
          byStore.set(id, byHour);
        }

        for (const r of rows ?? []) {
          if (r.type === "CANCELLED") continue;
          const byHour = byStore.get(r.store_id as string);
          if (!byHour) continue;
          // time = "HH:mm" Bangkok (calculé à la sync)
          const hour = parseInt((r.time ?? "").slice(0, 2), 10);
          if (!Number.isFinite(hour) || hour < OPEN_FROM || hour > OPEN_TO) continue;
          const total = r.type === "REFUND" ? -(r.total ?? 0) : (r.total ?? 0);
          const entry = byHour.get(hour)!;
          entry.revenue += total;
          // "Clients" : un reçu REFUND n'est pas un passage en boutique.
          if (r.type !== "REFUND") entry.count += 1;
        }

        return storeIds.map((id) => ({
          store_id: id,
          hourly: Array.from(byStore.get(id)!.entries()).map(([hour, v]) => ({ hour, revenue: v.revenue, count: v.count })),
        }));
      },
    );

    return Response.json({ from: dates[0], to: dates[dates.length - 1], days: dates.length, stores });
  } catch (e) {
    const msg = errorMessage(e);
    return Response.json({ error: msg }, { status: 500 });
  }
}
