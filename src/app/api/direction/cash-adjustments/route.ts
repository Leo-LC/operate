import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import { getUserPermissionsFromSession } from "@/core/permissions/server";
import { DEFAULT_ORG_ID } from "@/lib/constants";

/**
 * Ajustements owner du coffre affiché (Direction › Cash & Dépôts).
 *
 * Registre modifiable (owner uniquement) : chaque opération ajoute une ligne
 * (delta signé) dans direction_cash_adjustments ; une erreur se corrige par
 * l'opération inverse ou directement :
 *  - PATCH  : modifie le delta / le commentaire d'une ligne existante
 *    (audit via updated_by / updated_at).
 *  - DELETE : supprime une ligne erronée.
 * L'affiché = cash_safe (Google Sheets) + Σ delta — les sheets ne sont jamais
 * altérés : c'est un mouvement purement virtuel d'affichage (cacher de la
 * trésorerie, corriger un bug de sheet, anticiper du cash attendu…).
 *
 * Owner only : ces chiffres ne regardent que le owner de l'app.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function num(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

function text(value: unknown): string | null {
  const s = typeof value === "string" ? value.trim() : "";
  return s.length > 0 ? s.slice(0, 500) : null;
}

export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const perms = await getUserPermissionsFromSession(session);
  if (perms.global_role !== "owner") return Response.json({ error: "Forbidden" }, { status: 403 });

  const locationId = new URL(request.url).searchParams.get("locationId");
  if (!locationId) return Response.json({ error: "locationId requis" }, { status: 400 });

  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from("direction_cash_adjustments")
    .select("id, location_id, delta, comment, created_by, created_at, updated_by, updated_at")
    .eq("location_id", locationId)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) return Response.json({ error: error.message }, { status: 500 });

  const adjustments = (data ?? []).map((row) => ({
    id: String(row.id),
    locationId: String(row.location_id),
    delta: Number(row.delta),
    comment: row.comment === null || row.comment === undefined ? null : String(row.comment),
    createdBy: String(row.created_by),
    createdAt: String(row.created_at),
    updatedBy: row.updated_by === null || row.updated_by === undefined ? null : String(row.updated_by),
    updatedAt: row.updated_at === null || row.updated_at === undefined ? null : String(row.updated_at),
  }));
  return Response.json({ adjustments });
}

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const perms = await getUserPermissionsFromSession(session);
  // Ajustement réservé au owner (Pierre + owner de l'app).
  if (perms.global_role !== "owner") return Response.json({ error: "Forbidden" }, { status: 403 });

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const locationId = text(body.locationId);
  const delta = num(body.amount);
  const comment = text(body.comment);

  if (!locationId) return Response.json({ error: "Shop manquant" }, { status: 400 });
  if (delta === null || delta === 0) return Response.json({ error: "Montant requis (non nul)" }, { status: 400 });

  const supabase = getSupabaseServerClient();

  const { data: loc } = await supabase
    .from("locations")
    .select("id")
    .eq("id", locationId)
    .eq("organization_id", DEFAULT_ORG_ID)
    .maybeSingle();
  if (!loc) return Response.json({ error: "Shop inconnu" }, { status: 400 });

  const { error: insertError } = await supabase.from("direction_cash_adjustments").insert({
    organization_id: DEFAULT_ORG_ID,
    location_id: locationId,
    delta,
    comment,
    created_by: session.user.email ?? "unknown",
  });
  if (insertError) return Response.json({ error: insertError.message }, { status: 500 });

  return Response.json({ ok: true });
}

/**
 * PATCH : modifie le delta et/ou le commentaire d'un ajustement existant
 * (owner uniquement). L'audit trace la modification via updated_by/updated_at ;
 * created_by/created_at restent intacts (qui a saisi, quand).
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

  const delta = num(body.amount);
  const comment = text(body.comment);
  if (delta === null || delta === 0) return Response.json({ error: "Montant requis (non nul)" }, { status: 400 });

  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from("direction_cash_adjustments")
    .update({
      delta,
      comment,
      updated_by: session.user.email ?? "unknown",
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("organization_id", DEFAULT_ORG_ID)
    .select("id");
  if (error) return Response.json({ error: error.message }, { status: 500 });
  const rows = (data ?? []) as Array<Record<string, unknown>>;
  if (rows.length === 0) return Response.json({ error: "Ajustement introuvable" }, { status: 404 });

  return Response.json({ ok: true });
}

/** DELETE : supprime un ajustement erroné (owner uniquement), id en query param. */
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
    .from("direction_cash_adjustments")
    .delete()
    .eq("id", id)
    .eq("organization_id", DEFAULT_ORG_ID)
    .select("id");
  if (error) return Response.json({ error: error.message }, { status: 500 });
  const rows = (data ?? []) as Array<Record<string, unknown>>;
  if (rows.length === 0) return Response.json({ error: "Ajustement introuvable" }, { status: 404 });

  return Response.json({ ok: true });
}
