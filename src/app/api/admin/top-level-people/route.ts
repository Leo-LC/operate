import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import { writeAuditLog } from "@/modules/admin/lib/audit";
import { DEFAULT_ORG_ID } from "@/lib/constants";
import { isOperationalAdmin } from "@/core/permissions/guards";
import { sanitizeBankAccounts } from "@/modules/admin/lib/top-level-people";

/**
 * Top-level people : les boss et les associés (module Employees › Top level).
 * Liés à plusieurs shops, plusieurs comptes en banque, documents (passeport…).
 * Sert de source de vérité pour la saisie des dépôts (onglet Coffre).
 */

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!isOperationalAdmin(session.user.role)) return Response.json({ error: "Forbidden" }, { status: 403 });

  const supabase = getSupabaseServerClient();

  const { data: peopleData } = await supabase
    .from("top_level_people")
    .select("id, name, role, active, notes, created_at, updated_at")
    .eq("organization_id", DEFAULT_ORG_ID)
    .order("name");

  const personIds = ((peopleData ?? []) as Array<Record<string, unknown>>).map((row) => String(row.id));

  const [shopsResult, banksResult, docsResult] = await Promise.all([
    personIds.length > 0
      ? supabase.from("top_level_people_shops").select("person_id, location_id, locations(name)").in("person_id", personIds)
      : Promise.resolve({ data: [] as Array<Record<string, unknown>> | null, error: null as unknown }),
    personIds.length > 0
      ? supabase.from("top_level_people_bank_accounts").select("id, person_id, bank, label, account_number, holder_name").in("person_id", personIds)
      : Promise.resolve({ data: [] as Array<Record<string, unknown>> | null, error: null as unknown }),
    supabase.from("employee_documents").select("id, person_id").eq("organization_id", DEFAULT_ORG_ID).not("person_id", "is", null),
  ]);

  const shopsByPerson = new Map<string, Array<{ locationId: string; locationName: string }>>();
  for (const row of (shopsResult.data ?? []) as Array<Record<string, unknown>>) {
    const personId = String(row.person_id);
    const list = shopsByPerson.get(personId) ?? [];
    const location = (row.locations ?? null) as { name?: string } | null;
    list.push({ locationId: String(row.location_id), locationName: location?.name ?? "" });
    shopsByPerson.set(personId, list);
  }
  const banksByPerson = new Map<string, Array<{ id: string; bank: string; label: string | null; accountNumber: string | null; holderName: string | null }>>();
  for (const row of (banksResult.data ?? []) as Array<Record<string, unknown>>) {
    const personId = String(row.person_id);
    const list = banksByPerson.get(personId) ?? [];
    list.push({
      id: String(row.id),
      bank: String(row.bank),
      label: row.label === null || row.label === undefined ? null : String(row.label),
      accountNumber: row.account_number === null || row.account_number === undefined ? null : String(row.account_number),
      holderName: row.holder_name === null || row.holder_name === undefined ? null : String(row.holder_name),
    });
    banksByPerson.set(personId, list);
  }
  const docsCountByPerson = new Map<string, number>();
  for (const row of (docsResult.data ?? []) as Array<Record<string, unknown>>) {
    if (row.person_id === null || row.person_id === undefined) continue;
    const personId = String(row.person_id);
    docsCountByPerson.set(personId, (docsCountByPerson.get(personId) ?? 0) + 1);
  }

  const people = ((peopleData ?? []) as Array<Record<string, unknown>>).map((row) => {
    const id = String(row.id);
    return {
      id,
      name: String(row.name),
      role: String(row.role),
      active: Boolean(row.active),
      notes: row.notes === null || row.notes === undefined ? null : String(row.notes),
      createdAt: String(row.created_at),
      shops: shopsByPerson.get(id) ?? [],
      bankAccounts: banksByPerson.get(id) ?? [],
      documentsCount: docsCountByPerson.get(id) ?? 0,
    };
  });

  return Response.json({ people });
}

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!isOperationalAdmin(session.user.role)) return Response.json({ error: "Forbidden" }, { status: 403 });

  let body: { name?: unknown; role?: unknown; shops?: unknown; bankAccounts?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const name = typeof body.name === "string" ? body.name.trim() : "";
  const role = body.role === "boss" ? "boss" : "associé";
  if (!name || name.length > 60) return Response.json({ error: "Nom invalide" }, { status: 400 });
  const shops = Array.isArray(body.shops) ? (body.shops as unknown[]).map(String) : [];
  const banks = sanitizeBankAccounts(body.bankAccounts);
  if (!banks.ok) return Response.json({ error: banks.error }, { status: 400 });

  const supabase = getSupabaseServerClient();

  const { data: created, error: insertError } = await supabase
    .from("top_level_people")
    .insert({ organization_id: DEFAULT_ORG_ID, name, role, created_by: session.user.userId ?? null })
    .select("id, name, role, active")
    .single();
  if (insertError) return Response.json({ error: insertError.message }, { status: 500 });

  if (shops.length > 0) {
    await supabase.from("top_level_people_shops").insert(shops.map((locationId) => ({ person_id: created.id, location_id: locationId })));
  }
  if (banks.value.length > 0) {
    await supabase.from("top_level_people_bank_accounts").insert(banks.value.map((b) => ({ ...b, person_id: created.id })));
  }

  await writeAuditLog({
    userId: session.user.userId ?? null,
    action: "admin.top_level_people.create",
    moduleKey: "admin",
    entityType: "top_level_people",
    entityId: String(created.id),
    payload: { name, role, shops, banks: banks.value },
  });

  return Response.json({ person: { id: String(created.id), name: String(created.name), role: String(created.role) } }, { status: 201 });
}
