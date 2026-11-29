import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import { hasAllLocationsAccess, hasModuleAccess } from "@/core/permissions/guards";
import { getUserPermissionsFromSession } from "@/core/permissions/server";
import { DEFAULT_ORG_ID } from "@/lib/constants";
import { bangkokOffsetDate, bangkokYesterday } from "@/lib/dates";
import { REAL_ENTRY_FIELDS, realEntryAmount, type FreshnessRow } from "@/modules/direction/lib/freshness";

/**
 * État du coffre par boutique à date — métriques du tab « Coffre » de Direction.
 *
 * Source : daily_entries, fenêtre de 90 jours ≤ veille (jamais la journée en
 * cours). Seules les VRAIES saisies comptent (au moins un champ comptable non
 * nul — voir lib/freshness) : une ligne write-back Loyverse porte cash_safe = 0
 * et masquerait le dernier montant réellement saisi.
 */
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const perms = await getUserPermissionsFromSession(session);
  if (!hasModuleAccess(perms, "accounting") && !hasModuleAccess(perms, "reports") && !hasModuleAccess(perms, "direction")) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const yesterday = bangkokYesterday();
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
    .select(["location_id", "entry_date", ...REAL_ENTRY_FIELDS].join(", "))
    .eq("organization_id", DEFAULT_ORG_ID)
    .gte("entry_date", bangkokOffsetDate(-89))
    .lte("entry_date", yesterday)
    .order("entry_date");
  if (error) return Response.json({ error: error.message }, { status: 500 });

  // Vraies saisies seulement, groupées par boutique (déjà triées par date —
  // la dernière de chaque liste est la plus récente).
  const byLocation = new Map<string, FreshnessRow>();
  for (const row of (rowsData ?? []) as unknown as FreshnessRow[]) {
    if (realEntryAmount(row) <= 0) continue;
    byLocation.set(row.location_id, row);
  }

  const shops = allLocations.map((loc) => {
    const last = byLocation.get(loc.id);
    return {
      locationId: loc.id,
      locationName: loc.name,
      cashSafe: last ? Number(last.cash_safe ?? 0) : null,
      cashSafeDate: last?.entry_date ?? null,
    };
  });

  return Response.json({ asOf: yesterday, shops });
}
