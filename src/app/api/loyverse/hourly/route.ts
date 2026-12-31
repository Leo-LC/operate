import { isLoyverseConfiguredAsync } from "@/lib/loyverse/accounts-server";
import { errorMessage } from "@/lib/utils";
import { requireLoyverseAccess } from "@/modules/loyverse/lib/guard";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import { withServerCache } from "@/lib/server-cache";

/** TTL court : les receipts ne changent qu'à la sync (invalidée dans /sync). */
const HOURLY_CACHE_TTL_MS = 60_000;

export async function GET(request: Request) {
  const guard = await requireLoyverseAccess();
  if (!guard.ok) return guard.response;
  if (!(await isLoyverseConfiguredAsync())) return Response.json({ error: "Not configured" }, { status: 503 });

  const url = new URL(request.url);
  const date = url.searchParams.get("date");
  const fromParam = url.searchParams.get("from");
  const toParam = url.searchParams.get("to");
  const storeId = url.searchParams.get("store_id");

  // Legacy single-day: ?date=YYYY-MM-DD — ou plage: ?from=..&to=..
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
    dates = [date];
  } else {
    return Response.json({ error: "date or from/to required" }, { status: 400 });
  }

  if (!storeId) return Response.json({ error: "store_id required" }, { status: 400 });

  // Enforce location scope: restricted users can only query their assigned shops
  if (guard.allowedLocationIds !== null) {
    if (guard.allowedLocationIds.length === 0) {
      return Response.json({ error: "Forbidden" }, { status: 403 });
    }
    // Resolve location_id for the requested store_id and check access
    const supabase = getSupabaseServerClient();
    const { data: locRow } = await supabase
      .from("locations")
      .select("id")
      .eq("loyverse_store_id", storeId)
      .maybeSingle();
    const locationId = (locRow?.id as string | undefined) ?? null;
    // If no mapping exists, only owners/all-access should see it
    if (!locationId || !guard.allowedLocationIds.includes(locationId)) {
      return Response.json({ error: "Forbidden" }, { status: 403 });
    }
  }

  try {
    // Bucket by hour (Bangkok hour) — shops open 9am–9pm.
    // Sur plage: on cumule tous les jours (le client divise par le nb de jours pour la moyenne).
    // Lecture de la base (loyverse_receipts, écrit par la sync) — `time` est
    // déjà l'heure Bangkok HH:mm ; plus aucun fetch Loyverse par affichage.
    // Requête + agrégation en cache (clé = store + dates : la réponse est
    // identique pour tout utilisateur autorisé).
    const hourly = await withServerCache(
      `loyverse:hourly:${storeId}:${dates.join(",")}`,
      HOURLY_CACHE_TTL_MS,
      async () => {
        const OPEN_FROM = 9;
        const OPEN_TO = 21;
        const byHour = new Map<number, { revenue: number; count: number }>();
        for (let h = OPEN_FROM; h <= OPEN_TO; h++) byHour.set(h, { revenue: 0, count: 0 });

        const supabase = getSupabaseServerClient();
        const { data: rows, error } = await supabase
          .from("loyverse_receipts")
          .select("time, total, type")
          .eq("store_id", storeId)
          .in("date", dates);
        if (error) throw error;

        for (const r of rows ?? []) {
          if (r.type === "CANCELLED") continue;
          // time = "HH:mm" Bangkok (calculé à la sync)
          const hour = parseInt((r.time ?? "").slice(0, 2), 10);
          if (!Number.isFinite(hour) || hour < OPEN_FROM || hour > OPEN_TO) continue;
          const total = r.type === "REFUND" ? -(r.total ?? 0) : (r.total ?? 0);
          const entry = byHour.get(hour);
          if (!entry) continue;
          entry.revenue += total;
          // "Clients" : un reçu REFUND n'est pas un passage en boutique.
          if (r.type !== "REFUND") entry.count += 1;
        }

        return Array.from(byHour.entries()).map(([hour, v]) => ({ hour, revenue: v.revenue, count: v.count }));
      },
    );
    return Response.json({ date: dates.length === 1 ? dates[0] : undefined, from: dates[0], to: dates[dates.length - 1], days: dates.length, store_id: storeId, hourly });
  } catch (e) {
    const msg = errorMessage(e);
    return Response.json({ error: msg }, { status: 500 });
  }
}
