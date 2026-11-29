import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import { hasAllLocationsAccess, hasModuleAccess } from "@/core/permissions/guards";
import { getUserPermissionsFromSession } from "@/core/permissions/server";
import { DEFAULT_ORG_ID } from "@/lib/constants";
import { DEPOSIT_BANKS, DEPOSIT_PEOPLE } from "@/modules/direction/config";

/**
 * Dépôts versés sur les comptes des boss et associés.
 *
 * GET  : lecture pour les rôles du module direction (boss inclus) — dépôts
 *        d'une période, filtrables par boutiques.
 * POST : saisie OWNER uniquement (Pierre + owner de l'app).
 *
 * Le POST ne vérifie volontairement pas la borne « veille » : un dépôt est
 * daté du jour où le virement part, y compris aujourd'hui.
 */

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const perms = await getUserPermissionsFromSession(session);
  if (!hasModuleAccess(perms, "accounting") && !hasModuleAccess(perms, "reports") && !hasModuleAccess(perms, "direction")) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const from = searchParams.get("from") ?? "";
  const to = searchParams.get("to") ?? "";
  const locationsParam = searchParams.get("locations") ?? "all";
  if (!DATE_RE.test(from) || !DATE_RE.test(to) || from > to) {
    return Response.json({ error: "Invalid date range" }, { status: 400 });
  }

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
  const selectedIds = locationsParam === "all"
    ? allLocations.map((l) => l.id)
    : locationsParam.split(",").filter((id) => allLocations.some((l) => l.id === id));

  const { data: rowsData, error } = await supabase
    .from("boss_deposits")
    .select("id, location_id, entry_date, person, bank, amount, comment")
    .eq("organization_id", DEFAULT_ORG_ID)
    .gte("entry_date", from)
    .lte("entry_date", to)
    .order("entry_date", { ascending: false });
  if (error) return Response.json({ error: error.message }, { status: 500 });

  const nameById = new Map(allLocations.map((l) => [l.id, l.name]));
  const deposits = ((rowsData ?? []) as Record<string, unknown>[])
    .filter((row) => selectedIds.includes(String(row.location_id)))
    .map((row) => ({
      id: String(row.id),
      entryDate: String(row.entry_date),
      locationId: String(row.location_id),
      locationName: nameById.get(String(row.location_id)) ?? "",
      person: String(row.person),
      bank: String(row.bank),
      amount: Number(row.amount),
      comment: row.comment === null || row.comment === undefined ? null : String(row.comment),
    }));

  return Response.json({ period: { from, to }, locations: allLocations, deposits });
}

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const perms = await getUserPermissionsFromSession(session);
  // Saisie réservée au owner (Pierre + owner de l'app).
  if (perms.global_role !== "owner") return Response.json({ error: "Forbidden" }, { status: 403 });

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const entryDate = typeof body.entryDate === "string" ? body.entryDate : "";
  const locationId = typeof body.locationId === "string" ? body.locationId : "";
  const person = typeof body.person === "string" ? body.person.trim() : "";
  const bank = typeof body.bank === "string" ? body.bank.trim() : "";
  const comment = typeof body.comment === "string" ? body.comment.trim() : "";
  const amount = Number(body.amount);

  if (!DATE_RE.test(entryDate)) return Response.json({ error: "Date invalide" }, { status: 400 });
  if (!locationId) return Response.json({ error: "Shop manquant" }, { status: 400 });
  if (!person || person.length > 60) return Response.json({ error: "Personne invalide" }, { status: 400 });
  if (!bank || bank.length > 60) return Response.json({ error: "Banque invalide" }, { status: 400 });
  if (!Number.isFinite(amount) || amount <= 0) return Response.json({ error: "Montant invalide" }, { status: 400 });
  if (comment.length > 500) return Response.json({ error: "Commentaire trop long" }, { status: 400 });
  const knownPerson = DEPOSIT_PEOPLE.some((p) => p.name === person);
  if (!knownPerson) return Response.json({ error: "Personne inconnue — ajoute-la dans modules/direction/config.ts" }, { status: 400 });
  if (!(DEPOSIT_BANKS as readonly string[]).includes(bank)) {
    return Response.json({ error: "Banque inconnue — ajoute-la dans modules/direction/config.ts" }, { status: 400 });
  }

  const supabase = getSupabaseServerClient();
  const { data: location } = await supabase
    .from("locations")
    .select("id")
    .eq("id", locationId)
    .eq("organization_id", DEFAULT_ORG_ID)
    .eq("is_active", true)
    .maybeSingle();
  if (!location) return Response.json({ error: "Shop inconnu" }, { status: 400 });

  const { data: created, error: insertError } = await supabase
    .from("boss_deposits")
    .insert({
      organization_id: DEFAULT_ORG_ID,
      location_id: locationId,
      entry_date: entryDate,
      person,
      bank,
      amount,
      comment: comment || null,
      created_by: session.user.userId,
    })
    .select("id, location_id, entry_date, person, bank, amount, comment")
    .single();
  if (insertError) return Response.json({ error: insertError.message }, { status: 500 });

  return Response.json(
    {
      deposit: {
        id: String(created.id),
        entryDate: String(created.entry_date),
        locationId: String(created.location_id),
        person: String(created.person),
        bank: String(created.bank),
        amount: Number(created.amount),
        comment: created.comment === null || created.comment === undefined ? null : String(created.comment),
      },
    },
    { status: 201 },
  );
}
