import { getServerSession } from "next-auth";
import type { SupabaseClient } from "@supabase/supabase-js";
import { authOptions } from "@/lib/auth";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import { hasAllLocationsAccess, hasModuleAccess, hasSubModuleAccess } from "@/core/permissions/guards";
import { getUserPermissionsFromSession } from "@/core/permissions/server";
import { DEFAULT_ORG_ID } from "@/lib/constants";

/**
 * Dépôts versés sur les comptes des boss et associés.
 *
 * GET    : lecture pour les rôles du module direction (boss inclus) — dépôts
 *          d'une période filtrables par boutiques + les top-level people (nom,
 *          rôle, shops liés, comptes en banque) pour pré-remplir la saisie.
 * POST   : saisie OWNER uniquement (Pierre + owner de l'app). Accepte un dépôt
 *          unique ou une série ({ deposits: [...] }) pour l'entrée en tableau.
 * PATCH  : modification d'un dépôt existant (owner uniquement).
 * DELETE : suppression d'un dépôt (owner uniquement, ?id=).
 *
 * Le POST ne vérifie volontairement pas la borne « veille » : un dépôt est
 * daté du jour où le virement part, y compris aujourd'hui.
 */

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface DepositInput {
  entryDate: string;
  locationId: string;
  personId: string;
  amount: number;
  bank: string;
  comment: string;
}

function parseDepositRow(raw: Record<string, unknown>): DepositInput | string {
  const entryDate = typeof raw.entryDate === "string" ? raw.entryDate : "";
  const locationId = typeof raw.locationId === "string" ? raw.locationId : "";
  const personId = typeof raw.personId === "string" ? raw.personId : "";
  const bank = typeof raw.bank === "string" ? raw.bank.trim() : "";
  const comment = typeof raw.comment === "string" ? raw.comment.trim() : "";
  const amount = Number(raw.amount);

  if (!DATE_RE.test(entryDate)) return "Date invalide";
  if (!locationId) return "Shop manquant";
  if (!personId) return "Personne manquante";
  if (!bank || bank.length > 60) return "Banque invalide";
  if (!Number.isFinite(amount) || amount <= 0) return "Montant invalide";
  if (comment.length > 500) return "Commentaire trop long";
  return { entryDate, locationId, personId, amount, bank, comment };
}

/** Map une ligne `boss_deposits` vers la shape JSON renvoyée au client. */
function toDepositJson(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    entryDate: String(row.entry_date),
    locationId: String(row.location_id),
    personId: row.person_id === null || row.person_id === undefined ? null : String(row.person_id),
    person: String(row.person ?? ""),
    bank: String(row.bank),
    amount: Number(row.amount),
    comment: row.comment === null || row.comment === undefined ? null : String(row.comment),
  };
}

type RefCheck = { names: Map<string, string> } | { error: string; status: number };

/**
 * Vérifie que les personnes et les shops d'un lot existent dans
 * l'organisation ; renvoie le nom (snapshot) par personne.
 */
async function validateRefs(supabase: SupabaseClient, parsed: DepositInput[]): Promise<RefCheck> {
  // Personnes : nom (snapshot) + existence.
  const personIds = Array.from(new Set(parsed.map((d) => d.personId)));
  const { data: peopleRows, error: peopleError } = await supabase
    .from("top_level_people")
    .select("id, name")
    .eq("organization_id", DEFAULT_ORG_ID)
    .in("id", personIds);
  if (peopleError) return { error: peopleError.message, status: 500 };
  const names = new Map(((peopleRows ?? []) as Array<Record<string, unknown>>).map((row) => [String(row.id), String(row.name)]));
  for (const d of parsed) {
    if (!names.has(d.personId)) return { error: "Personne inconnue", status: 400 };
  }

  // Shops : existence dans l'organisation.
  const locationIds = Array.from(new Set(parsed.map((d) => d.locationId)));
  const { data: locationRows, error: locationError } = await supabase
    .from("locations")
    .select("id")
    .eq("organization_id", DEFAULT_ORG_ID)
    .eq("is_active", true)
    .in("id", locationIds);
  if (locationError) return { error: locationError.message, status: 500 };
  const knownLocations = new Set(((locationRows ?? []) as Array<Record<string, unknown>>).map((row) => String(row.id)));
  for (const d of parsed) {
    if (!knownLocations.has(d.locationId)) return { error: "Shop inconnu", status: 400 };
  }

  return { names };
}

export async function GET(request: Request) {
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

  const { searchParams } = new URL(request.url);
  const from = searchParams.get("from") ?? "";
  const to = searchParams.get("to") ?? "";
  const locationsParam = searchParams.get("locations") ?? "all";
  if (!DATE_RE.test(from) || !DATE_RE.test(to) || from > to) {
    return Response.json({ error: "Invalid date range" }, { status: 400 });
  }

  const supabase = getSupabaseServerClient();
  // Tout en parallèle : boss_deposits ne dépend d'aucune autre requête
  // (filtrage boutique appliqué après coup côté serveur).
  const [{ data: locsData }, { data: peopleData }, { data: peopleShopsData }, { data: peopleBanksData }, { data: rowsData, error }] = await Promise.all([
    supabase
      .from("locations")
      .select("id, name")
      .eq("organization_id", DEFAULT_ORG_ID)
      .eq("is_active", true)
      .order("name"),
    supabase
      .from("top_level_people")
      .select("id, name, role, active")
      .eq("organization_id", DEFAULT_ORG_ID)
      .eq("active", true)
      .order("name"),
    supabase.from("top_level_people_shops").select("person_id, location_id"),
    supabase.from("top_level_people_bank_accounts").select("person_id, bank, label, account_number").order("created_at"),
    supabase
      .from("boss_deposits")
      .select("id, location_id, entry_date, person_id, person, bank, amount, comment")
      .eq("organization_id", DEFAULT_ORG_ID)
      .gte("entry_date", from)
      .lte("entry_date", to)
      .order("entry_date", { ascending: false }),
  ]);
  if (error) return Response.json({ error: error.message }, { status: 500 });

  const allLocations = ((locsData ?? []) as { id: string; name: string }[]).filter((l) =>
    hasAllLocationsAccess(perms) ? true : perms.location_access.some((a) => a.location_id === l.id),
  );
  const selectedIds = locationsParam === "all"
    ? allLocations.map((l) => l.id)
    : locationsParam.split(",").filter((id) => allLocations.some((l) => l.id === id));

  const shopsByPerson = new Map<string, string[]>();
  for (const row of (peopleShopsData ?? []) as Array<Record<string, unknown>>) {
    const personId = String(row.person_id);
    const list = shopsByPerson.get(personId) ?? [];
    list.push(String(row.location_id));
    shopsByPerson.set(personId, list);
  }
  const banksByPerson = new Map<string, Array<{ bank: string; label: string | null; accountNumber: string | null }>>();
  for (const row of (peopleBanksData ?? []) as Array<Record<string, unknown>>) {
    const personId = String(row.person_id);
    const list = banksByPerson.get(personId) ?? [];
    list.push({
      bank: String(row.bank),
      label: row.label === null || row.label === undefined ? null : String(row.label),
      accountNumber: row.account_number === null || row.account_number === undefined ? null : String(row.account_number),
    });
    banksByPerson.set(personId, list);
  }
  const people = ((peopleData ?? []) as Array<Record<string, unknown>>).map((row) => {
    const id = String(row.id);
    return {
      id,
      name: String(row.name),
      role: String(row.role),
      shops: shopsByPerson.get(id) ?? [],
      bankAccounts: banksByPerson.get(id) ?? [],
    };
  });

  const nameById = new Map(allLocations.map((l) => [l.id, l.name]));
  const deposits = ((rowsData ?? []) as Array<Record<string, unknown>>)
    .filter((row) => selectedIds.includes(String(row.location_id)))
    .map((row) => ({
      id: String(row.id),
      entryDate: String(row.entry_date),
      locationId: String(row.location_id),
      locationName: nameById.get(String(row.location_id)) ?? "",
      personId: row.person_id === null || row.person_id === undefined ? null : String(row.person_id),
      person: String(row.person ?? ""),
      bank: String(row.bank),
      amount: Number(row.amount),
      comment: row.comment === null || row.comment === undefined ? null : String(row.comment),
    }));

  return Response.json({ period: { from, to }, locations: allLocations, people, deposits });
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

  // Série ({ deposits: [...] }) ou dépôt unique (ancien format, gardé pour compat).
  const rowsInput: unknown[] = Array.isArray(body.deposits) ? (body.deposits as unknown[]) : [body];
  if (rowsInput.length === 0) return Response.json({ error: "Aucun dépôt à enregistrer" }, { status: 400 });
  if (rowsInput.length > 50) return Response.json({ error: "Maximum 50 dépôts par lot" }, { status: 400 });

  const parsed: DepositInput[] = [];
  for (const row of rowsInput) {
    const result = parseDepositRow(row as Record<string, unknown>);
    if (typeof result === "string") return Response.json({ error: result }, { status: 400 });
    parsed.push(result);
  }

  const supabase = getSupabaseServerClient();

  const refs = await validateRefs(supabase, parsed);
  if ("error" in refs) return Response.json({ error: refs.error }, { status: refs.status });

  const { data: createdRows, error: insertError } = await supabase
    .from("boss_deposits")
    .insert(
      parsed.map((d) => ({
        organization_id: DEFAULT_ORG_ID,
        location_id: d.locationId,
        entry_date: d.entryDate,
        person_id: d.personId,
        person: refs.names.get(d.personId) ?? "",
        bank: d.bank,
        amount: d.amount,
        comment: d.comment || null,
        created_by: session.user.userId ?? null,
      })),
    )
    .select("id, location_id, entry_date, person_id, person, bank, amount, comment");
  if (insertError) return Response.json({ error: insertError.message }, { status: 500 });

  const deposits = ((createdRows ?? []) as Array<Record<string, unknown>>).map(toDepositJson);

  return Response.json({ deposits }, { status: 201 });
}

/**
 * PATCH : modification d'un dépôt existant (owner uniquement).
 * Mêmes validations que le POST, sur une ligne identifiée par son id.
 */
export async function PATCH(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const perms = await getUserPermissionsFromSession(session);
  if (perms.global_role !== "owner") return Response.json({ error: "Forbidden" }, { status: 403 });

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const id = typeof body.id === "string" ? body.id : "";
  if (!UUID_RE.test(id)) return Response.json({ error: "Identifiant invalide" }, { status: 400 });

  const parsed = parseDepositRow(body);
  if (typeof parsed === "string") return Response.json({ error: parsed }, { status: 400 });

  const supabase = getSupabaseServerClient();
  const refs = await validateRefs(supabase, [parsed]);
  if ("error" in refs) return Response.json({ error: refs.error }, { status: refs.status });

  const { data, error } = await supabase
    .from("boss_deposits")
    .update({
      location_id: parsed.locationId,
      entry_date: parsed.entryDate,
      person_id: parsed.personId,
      person: refs.names.get(parsed.personId) ?? "",
      bank: parsed.bank,
      amount: parsed.amount,
      comment: parsed.comment || null,
    })
    .eq("id", id)
    .eq("organization_id", DEFAULT_ORG_ID)
    .select("id, location_id, entry_date, person_id, person, bank, amount, comment");
  if (error) return Response.json({ error: error.message }, { status: 500 });
  const rows = (data ?? []) as Array<Record<string, unknown>>;
  if (rows.length === 0) return Response.json({ error: "Dépôt introuvable" }, { status: 404 });

  return Response.json({ deposit: toDepositJson(rows[0]) });
}

/** DELETE : suppression d'un dépôt (owner uniquement), id en query param. */
export async function DELETE(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const perms = await getUserPermissionsFromSession(session);
  if (perms.global_role !== "owner") return Response.json({ error: "Forbidden" }, { status: 403 });

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id") ?? "";
  if (!UUID_RE.test(id)) return Response.json({ error: "Identifiant invalide" }, { status: 400 });

  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from("boss_deposits")
    .delete()
    .eq("id", id)
    .eq("organization_id", DEFAULT_ORG_ID)
    .select("id");
  if (error) return Response.json({ error: error.message }, { status: 500 });
  const rows = (data ?? []) as Array<Record<string, unknown>>;
  if (rows.length === 0) return Response.json({ error: "Dépôt introuvable" }, { status: 404 });

  return Response.json({ ok: true });
}
