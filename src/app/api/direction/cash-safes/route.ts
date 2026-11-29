import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import { hasAllLocationsAccess, hasModuleAccess } from "@/core/permissions/guards";
import { getUserPermissionsFromSession } from "@/core/permissions/server";
import { DEFAULT_ORG_ID } from "@/lib/constants";
import { bangkokOffsetDate, bangkokYesterday } from "@/lib/dates";
import { REAL_ENTRY_FIELDS, realEntryAmount, type FreshnessRow } from "@/modules/direction/lib/freshness";

/**
 * Coffre par boutique — métriques dédiées du tab « Coffre » de Direction.
 *
 * Source : daily_entries. La série ne retient que les VRAIES saisies (au moins
 * un champ comptable non nul — voir lib/freshness) : une ligne write-back
 * Loyverse porte cash_safe = 0 et ferait plonger la courbe à zéro.
 *
 * - Fenêtre de requête fixe : 90 jours ≤ veille (jamais la journée en cours).
 * - `days` (7/30/90) borne la série affichée ; le dernier montant connu reste
 *   lu sur les 90 jours pour ne jamais afficher « Non renseigné » à tort.
 * - delta = coffre du jour − coffre de la vraie saisie précédente (la chaîne
 *   du sheet) ; null pour la toute première saisie de la fenêtre de requête.
 */

const MAX_WINDOW_DAYS = 90;

export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const perms = await getUserPermissionsFromSession(session);
  if (!hasModuleAccess(perms, "accounting") && !hasModuleAccess(perms, "reports") && !hasModuleAccess(perms, "direction")) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const requestedDays = Number(searchParams.get("days") ?? "30");
  const days = [7, 30, 90].includes(requestedDays) ? requestedDays : 30;

  const yesterday = bangkokYesterday();
  const windowStart = bangkokOffsetDate(-(days - 1));
  const queryStart = bangkokOffsetDate(-(MAX_WINDOW_DAYS - 1));

  const supabase = getSupabaseServerClient();
  const { data: locsData } = await supabase
    .from("locations")
    .select("id, name")
    .eq("organization_id", DEFAULT_ORG_ID)
    .eq("is_active", true)
    .order("name");

  const allLocations = ((locsData ?? []) as { id: string; name: string }[]).filter((l) =>
    hasAllLocationsAccess(perms) ? true : perms.location_access.some((a) => a.location_id === l.id),
  );

  const { data: rowsData, error } = await supabase
    .from("daily_entries")
    .select(["location_id", "entry_date", "updated_at", "cash_to_boss", ...REAL_ENTRY_FIELDS].join(", "))
    .eq("organization_id", DEFAULT_ORG_ID)
    .gte("entry_date", queryStart)
    .lte("entry_date", yesterday)
    .order("entry_date");
  if (error) return Response.json({ error: error.message }, { status: 500 });

  // Vraies saisies seulement, groupées par boutique et déjà triées par date.
  const allRows = (rowsData ?? []) as unknown as FreshnessRow[];
  const realRows = allRows.filter((row) => realEntryAmount(row) > 0);
  const byLocation = new Map<string, FreshnessRow[]>();
  for (const row of realRows) {
    const list = byLocation.get(row.location_id) ?? [];
    list.push(row);
    byLocation.set(row.location_id, list);
  }

  interface SeriesPoint { date: string; amount: number; delta: number | null; toBoss: number }
  const shops = allLocations.map((loc) => {
    const rows = byLocation.get(loc.id) ?? [];
    const fullSeries: SeriesPoint[] = [];
    let prevAmount: number | null = null;
    for (const row of rows) {
      const amount = Number(row.cash_safe ?? 0);
      const toBoss = Number(row.cash_to_boss ?? 0);
      fullSeries.push({
        date: row.entry_date,
        amount,
        delta: prevAmount === null ? null : amount - prevAmount,
        toBoss,
      });
      prevAmount = amount;
    }
    const last = fullSeries[fullSeries.length - 1] ?? null;
    const lastReal = rows[rows.length - 1] ?? null;
    const series = fullSeries.filter((p) => p.date >= windowStart);
    const firstInWindow = series[0] ?? null;
    // Variation sur la fenêtre : dernier connu moins premier point de la fenêtre.
    const change = last && firstInWindow && last.date !== firstInWindow.date
      ? last.amount - firstInWindow.amount
      : null;
    return {
      locationId: loc.id,
      locationName: loc.name,
      cashSafe: last?.amount ?? null,
      cashSafeDate: last?.date ?? null,
      lastUpdatedAt: typeof lastReal?.updated_at === "string" ? lastReal.updated_at : null,
      change,
      toBossTotal: series.reduce((s, p) => s + p.toBoss, 0),
      series,
    };
  });

  return Response.json({
    asOf: yesterday,
    days,
    total: shops.reduce((s, shop) => (shop.cashSafe === null ? s : s + shop.cashSafe), 0),
    shops,
  });
}
