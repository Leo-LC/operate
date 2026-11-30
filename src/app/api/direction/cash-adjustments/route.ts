import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import { getUserPermissionsFromSession } from "@/core/permissions/server";
import { DEFAULT_ORG_ID } from "@/lib/constants";

/**
 * Ajustements owner du coffre affiché (Direction › Cash & Dépôts).
 *
 * Registre immuable : chaque opération ajoute une ligne dans
 * direction_cash_adjustments, on ne modifie ni ne supprime (une erreur se
 * corrige par l'opération inverse). Sommes pilotant l'affichage :
 *   affiché     = cash_safe (sheets) + Σ delta_visible − Σ delta_setaside
 *   mini-coffre = Σ delta_setaside
 *
 * Kinds (validés ici, jamais côté client) :
 *   - "setaside"    : mettre de côté    → affiché −X, mini-coffre +X
 *   - "reintegrate" : réintégrer        → affiché +X, mini-coffre −X
 *   - "direct"      : ajustement signé  → affiché ±X (cash attendu, bug de sheet…)
 *
 * Owner only : le mini-coffre ne doit pas fuiter vers la direction/associés.
 */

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
    .select("id, location_id, delta_visible, delta_setaside, comment, created_by, created_at")
    .eq("location_id", locationId)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) return Response.json({ error: error.message }, { status: 500 });

  const adjustments = (data ?? []).map((row) => ({
    id: String(row.id),
    locationId: String(row.location_id),
    deltaVisible: Number(row.delta_visible),
    deltaSetaside: Number(row.delta_setaside),
    comment: row.comment === null || row.comment === undefined ? null : String(row.comment),
    createdBy: String(row.created_by),
    createdAt: String(row.created_at),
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
  const kind = typeof body.kind === "string" ? body.kind : "";
  const amount = num(body.amount);
  const comment = text(body.comment);

  if (!locationId) return Response.json({ error: "Shop manquant" }, { status: 400 });
  if (!["setaside", "reintegrate", "direct"].includes(kind)) {
    return Response.json({ error: "Type d'ajustement inconnu" }, { status: 400 });
  }
  if (kind === "direct") {
    if (amount === null || amount === 0) return Response.json({ error: "Montant requis (non nul)" }, { status: 400 });
  } else if (amount === null || amount <= 0) {
    return Response.json({ error: "Montant doit être positif" }, { status: 400 });
  }

  const supabase = getSupabaseServerClient();

  const { data: loc } = await supabase
    .from("locations")
    .select("id")
    .eq("id", locationId)
    .eq("organization_id", DEFAULT_ORG_ID)
    .maybeSingle();
  if (!loc) return Response.json({ error: "Shop inconnu" }, { status: 400 });

  // Réintégration : pas plus que ce qui est réellement de côté.
  if (kind === "reintegrate") {
    const { data: rows, error: sumError } = await supabase
      .from("direction_cash_adjustments")
      .select("delta_setaside")
      .eq("location_id", locationId);
    if (sumError) return Response.json({ error: sumError.message }, { status: 500 });
    const setaside = (rows ?? []).reduce((s, r) => s + Number(r.delta_setaside), 0);
    if (amount! > setaside + 0.005) {
      return Response.json(
        { error: `Impossible : seulement ${Math.round(setaside).toLocaleString("en-US")}฿ de côté sur ce shop` },
        { status: 400 },
      );
    }
  }

  const deltaVisible = kind === "setaside" ? -amount! : amount!;
  const deltaSetaside = kind === "setaside" ? amount! : kind === "reintegrate" ? -amount! : 0;

  const { error: insertError } = await supabase.from("direction_cash_adjustments").insert({
    organization_id: DEFAULT_ORG_ID,
    location_id: locationId,
    delta_visible: deltaVisible,
    delta_setaside: deltaSetaside,
    comment,
    created_by: session.user.email ?? "unknown",
  });
  if (insertError) return Response.json({ error: insertError.message }, { status: 500 });

  return Response.json({ ok: true });
}
