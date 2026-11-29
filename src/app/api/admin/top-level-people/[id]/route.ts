import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import { writeAuditLog } from "@/modules/admin/lib/audit";
import { DEFAULT_ORG_ID } from "@/lib/constants";
import { isOperationalAdmin } from "@/core/permissions/guards";
import { sanitizeBankAccounts } from "@/modules/admin/lib/top-level-people";

/** Mise à jour d'une top-level person : nom, rôle, actif, shops, comptes en banque. */
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!isOperationalAdmin(session.user.role)) return Response.json({ error: "Forbidden" }, { status: 403 });

  const { id: personId } = await params;

  let body: { name?: unknown; role?: unknown; active?: unknown; shops?: unknown; bankAccounts?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const supabase = getSupabaseServerClient();

  const { data: existing, error: fetchError } = await supabase
    .from("top_level_people")
    .select("id, name")
    .eq("id", personId)
    .eq("organization_id", DEFAULT_ORG_ID)
    .single();
  if (fetchError || !existing) return Response.json({ error: "Person not found" }, { status: 404 });

  const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };

  if (body.name !== undefined) {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name || name.length > 60) return Response.json({ error: "Nom invalide" }, { status: 400 });
    updates.name = name;
  }
  if (body.role !== undefined) {
    if (body.role !== "boss" && body.role !== "associé") return Response.json({ error: "Rôle invalide" }, { status: 400 });
    updates.role = body.role;
  }
  if (body.active !== undefined) {
    updates.active = Boolean(body.active);
  }

  const { error: updateError } = await supabase
    .from("top_level_people")
    .update(updates)
    .eq("id", personId);
  if (updateError) return Response.json({ error: updateError.message }, { status: 500 });

  // Shops : remplacement complet (la liste vient du formulaire).
  if (Array.isArray(body.shops)) {
    const shops = (body.shops as unknown[]).map(String).filter(Boolean);
    const { error: deleteShopsError } = await supabase
      .from("top_level_people_shops")
      .delete()
      .eq("person_id", personId);
    if (deleteShopsError) return Response.json({ error: deleteShopsError.message }, { status: 500 });
    if (shops.length > 0) {
      const { error: insertShopsError } = await supabase
        .from("top_level_people_shops")
        .insert(shops.map((locationId) => ({ person_id: personId, location_id: locationId })));
      if (insertShopsError) return Response.json({ error: insertShopsError.message }, { status: 500 });
    }
  }

  // Comptes en banque : remplacement complet (simple et cohérent avec le formulaire).
  if (body.bankAccounts !== undefined) {
    const banks = sanitizeBankAccounts(body.bankAccounts);
    if (!banks.ok) return Response.json({ error: banks.error }, { status: 400 });
    const { error: deleteBanksError } = await supabase
      .from("top_level_people_bank_accounts")
      .delete()
      .eq("person_id", personId);
    if (deleteBanksError) return Response.json({ error: deleteBanksError.message }, { status: 500 });
    if (banks.value.length > 0) {
      const { error: insertBanksError } = await supabase
        .from("top_level_people_bank_accounts")
        .insert(banks.value.map((b) => ({ ...b, person_id: personId })));
      if (insertBanksError) return Response.json({ error: insertBanksError.message }, { status: 500 });
    }
  }

  await writeAuditLog({
    userId: session.user.userId ?? null,
    action: "admin.top_level_people.update",
    moduleKey: "admin",
    entityType: "top_level_people",
    entityId: personId,
    payload: { changes: body },
  });

  return Response.json({ ok: true });
}
