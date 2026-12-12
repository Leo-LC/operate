import { getProjectAccess, isValidUuid } from "@/modules/projects/lib/guard";
import { positionAfter, needsRenormalize } from "@/modules/projects/lib/board";
import { MAX_CANVAS_BYTES, normalizeCanvasContent } from "@/modules/projects/lib/canvas";
import { PROJECT_STATUSES, type ProjectStatus } from "@/modules/projects/types";

/**
 * PATCH  /api/projects/cards/[id] → move (status + afterId), take/release
 *                                   (carrierId), retitle, or save the canvas.
 * DELETE /api/projects/cards/[id] → remove the project and its attachments.
 *
 * Moves carry the version the client read; a stale version is rejected with
 * the current state instead of silently overwriting the other participant.
 * Canvas saves deliberately omit the version: the document is last-write-wins.
 */

const STATUSES: readonly ProjectStatus[] = PROJECT_STATUSES;

interface PatchBody {
  version?: number;
  status?: string;
  carrierId?: string | null;
  title?: string;
  content?: unknown;
  afterId?: string | null;
}

export async function PATCH(
  request: Request,
  { params }: { params: { id: string } },
) {
  const accessResult = await getProjectAccess();
  if (accessResult.op !== "ok") return accessResult.response;
  const { supabase, access } = accessResult;
  const cardId = params.id;

  if (!isValidUuid(cardId)) {
    return Response.json({ error: "Invalid card id" }, { status: 400 });
  }

  let body: PatchBody;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const { data: card, error: cardError } = await supabase
    .from("project_cards")
    .select("*")
    .eq("id", cardId)
    .single();

  if (cardError || !card) {
    return Response.json({ error: "Projet introuvable." }, { status: 404 });
  }

  if (typeof body.version === "number" && body.version !== card.version) {
    return Response.json(
      { error: "Quelqu'un a modifié ce projet — l'état actuel s'affiche.", stale: true },
      { status: 409 },
    );
  }

  const updates: Record<string, unknown> = {};

  if (body.status !== undefined) {
    if (!STATUSES.includes(body.status as ProjectStatus)) {
      return Response.json({ error: "Statut inconnu." }, { status: 400 });
    }
    updates.status = body.status;
    updates.done_at = body.status === "done" ? new Date().toISOString() : null;
  }

  if (body.carrierId !== undefined) {
    if (body.carrierId === null) {
      updates.carrier_id = null;
    } else if (isValidUuid(body.carrierId)) {
      const allowed = access.participants.some((p) => p.id === body.carrierId);
      if (!allowed) {
        return Response.json({ error: "Ce participant n'existe pas sur ce board." }, { status: 400 });
      }
      updates.carrier_id = body.carrierId;
    } else {
      return Response.json({ error: "Porteur invalide." }, { status: 400 });
    }
  }

  if (body.title !== undefined) {
    const title = typeof body.title === "string" ? body.title.trim() : "";
    if (title.length < 1 || title.length > 200) {
      return Response.json({ error: "Le titre doit contenir entre 1 et 200 caractères." }, { status: 400 });
    }
    updates.title = title;
  }

  if (body.content !== undefined) {
    if (!Array.isArray(body.content)) {
      return Response.json({ error: "Contenu invalide." }, { status: 400 });
    }
    const content = normalizeCanvasContent(body.content, "project-files");
    if (JSON.stringify(content).length > MAX_CANVAS_BYTES) {
      return Response.json({ error: "La page du projet est trop lourde." }, { status: 413 });
    }
    updates.content = content;
  }

  if (Object.keys(updates).length === 0 && body.afterId === undefined) {
    return Response.json({ error: "Rien à mettre à jour." }, { status: 400 });
  }

  // Position: recompute whenever the card changes column or asks to land
  // after a specific sibling. afterId is validated against the target column.
  if (body.status !== undefined || body.afterId !== undefined) {
    const targetStatus = (updates.status ?? card.status) as ProjectStatus;
    const { data: siblings, error: siblingsError } = await supabase
      .from("project_cards")
      .select("id, position")
      .eq("status", targetStatus)
      .neq("id", cardId)
      .order("position");
    if (siblingsError) {
      return Response.json({ error: "Could not move the project. Try again." }, { status: 500 });
    }
    const sorted = (siblings ?? []).map((s: { id: string; position: number }) => ({
      id: s.id as string,
      position: Number(s.position),
    }));
    let afterId = body.afterId ?? null;
    if (afterId !== null && !sorted.some((s) => s.id === afterId)) afterId = null;
    updates.position = positionAfter(sorted, afterId);
  }

  if (Object.keys(updates).length > 0) {
    updates.version = card.version + 1;
    updates.updated_at = new Date().toISOString();
  }

  const { data: updated, error: updateError } = await supabase
    .from("project_cards")
    .update(updates)
    .eq("id", cardId)
    .select("*")
    .single();

  if (updateError || !updated) {
    return Response.json({ error: "Could not update the project. Try again." }, { status: 500 });
  }

  // Renormalize the column when repeated midpoints collapsed the gaps.
  const targetStatus = (updated.status as ProjectStatus);
  const { data: column } = await supabase
    .from("project_cards")
    .select("id, position")
    .eq("status", targetStatus)
    .order("position");
  const positions = (column ?? []).map((c: { position: number }) => Number(c.position));
  if (needsRenormalize(positions) && column) {
    type Col = { id: string; position: number };
    const rows = (column as Col[]).map((c, index) => ({
      id: c.id,
      position: (index + 1) * 1024,
    }));
    await Promise.all(
      rows.map((r) =>
        supabase
          .from("project_cards")
          .update({ position: r.position })
          .eq("id", r.id),
      ),
    );
  }

  return Response.json({ ok: true, card: { ...updated, position: Number(updated.position) } });
}

export async function DELETE(
  _request: Request,
  { params }: { params: { id: string } },
) {
  const accessResult = await getProjectAccess();
  if (accessResult.op !== "ok") return accessResult.response;
  const { supabase } = accessResult;
  const cardId = params.id;

  if (!isValidUuid(cardId)) {
    return Response.json({ error: "Invalid card id" }, { status: 400 });
  }

  // Clean the storage objects first (the rows cascade away on delete).
  const { data: files } = await supabase
    .from("project_card_files")
    .select("storage_path")
    .eq("card_id", cardId);

  const paths = (files ?? []).map((f: { storage_path: string }) => f.storage_path);
  if (paths.length > 0) {
    await supabase.storage.from("project-files").remove(paths);
  }

  const { error } = await supabase.from("project_cards").delete().eq("id", cardId);
  if (error) {
    return Response.json({ error: "Could not delete the project. Try again." }, { status: 500 });
  }

  return Response.json({ ok: true });
}
