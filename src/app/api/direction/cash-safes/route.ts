import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import { hasAllLocationsAccess, hasModuleAccess, hasSubModuleAccess } from "@/core/permissions/guards";
import { getUserPermissionsFromSession } from "@/core/permissions/server";
import { DEFAULT_ORG_ID } from "@/lib/constants";
import { bangkokOffsetDate, bangkokYesterday } from "@/lib/dates";
import { REAL_ENTRY_FIELDS, lastRealEntryByShop, type FreshnessRow } from "@/modules/direction/lib/freshness";

/**
 * État du coffre par boutique à date — métriques du tab « Coffre » de Direction.
 *
 * Source : la colonne cash_safe des accounting sheets, importée dans
 * daily_entries (cron quotidien de midi ou import manuel via le bouton owner).
 * Fenêtre de 90 jours ≤ veille (jamais la journée en cours). Seules les VRAIES
 * saisies comptent (au moins un champ comptable non nul — voir lib/freshness) :
 * une ligne write-back Loyverse porte cash_safe = 0 et masquerait le dernier
 * montant réellement saisi.
 *
 * `lastUpdatedAt` = dernière modification de l'une des lignes affichées
 * (max des updated_at) — alimente le libellé « Données mises à jour le … ».
 */
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const perms = await getUserPermissionsFromSession(session);
  if (!hasModuleAccess(perms, "accounting") && !hasModuleAccess(perms, "reports") && !hasModuleAccess(perms, "direction")) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  // Les users `direction` ont en plus besoin de la sous-permission
  // « direction.coffre » (Admin › Users › Module Access).
  if (perms.global_role === "direction" && !hasSubModuleAccess(perms, "direction.coffre")) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const yesterday = bangkokYesterday();
  const supabase = getSupabaseServerClient();

  // Requêtes indépendantes en parallèle : locations, daily_entries (90 j) et
  // ajustements ne dépendent pas l'une de l'autre — la latence de l'onglet
  // est le max des trois, pas leur somme.
  const [locsRes, entriesRes, adjRes] = await Promise.all([
    supabase
      .from("locations")
      .select("id, name")
      .eq("organization_id", DEFAULT_ORG_ID)
      .eq("is_active", true)
      .order("name"),
    supabase
      .from("daily_entries")
      .select(["location_id", "entry_date", "updated_at", ...REAL_ENTRY_FIELDS].join(", "))
      .eq("organization_id", DEFAULT_ORG_ID)
      .gte("entry_date", bangkokOffsetDate(-89))
      .lte("entry_date", yesterday)
      .order("entry_date"),
    supabase
      .from("direction_cash_adjustments")
      .select("location_id, delta"),
  ]);
  if (entriesRes.error) return Response.json({ error: entriesRes.error.message }, { status: 500 });

  const allLocations = ((locsRes.data ?? []) as { id: string; name: string }[]).filter((l) =>
    hasAllLocationsAccess(perms) ? true : perms.location_access.some((a) => a.location_id === l.id),
  );

  // Dernière vraie saisie par boutique — règle pure testée dans lib/freshness.
  const byLocation = lastRealEntryByShop((entriesRes.data ?? []) as unknown as FreshnessRow[], yesterday);

  // Ajustements owner (mouvements virtuels signés sur l'affiché) : l'affiché
  // les inclut pour tous les rôles ; le détail (réel / ajustement total)
  // n'est renvoyé qu'au owner — la direction ne doit pas voir les retraits
  // virtuels.
  const isOwner = perms.global_role === "owner";
  const adjSums = new Map<string, number>();
  for (const row of adjRes.data ?? []) {
    const key = String(row.location_id);
    adjSums.set(key, (adjSums.get(key) ?? 0) + Number(row.delta));
  }

  const shops = allLocations.map((loc) => {
    const last = byLocation.get(loc.id);
    const totalDelta = adjSums.get(loc.id) ?? 0;
    const realCashSafe = last?.cashSafe ?? null;
    const displayed =
      realCashSafe === null
        ? totalDelta !== 0
          ? totalDelta
          : null
        : realCashSafe + totalDelta;
    return {
      locationId: loc.id,
      locationName: loc.name,
      cashSafe: displayed,
      cashSafeDate: last?.cashSafeDate ?? null,
      updatedAt: last?.lastUpdatedAt ?? null,
      // Détail owner only — jamais sérialisé pour les autres rôles.
      ...(isOwner ? { realCashSafe, totalDelta } : {}),
    };
  });

  const lastUpdatedAt = shops.reduce<string | null>(
    (max, s) => (s.updatedAt && (!max || s.updatedAt > max) ? s.updatedAt : max),
    null,
  );

  return Response.json({ asOf: yesterday, lastUpdatedAt, shops });
}
