import { getProjectAccess, isValidUuid } from "@/modules/projects/lib/guard";
import { collectMediaPaths, signCanvasContent } from "@/modules/projects/lib/canvas";
import type { CardDetailPayload, ProjectParticipant } from "@/modules/projects/types";

/** GET /api/projects/cards/[id]/detail — card + its free-form canvas. */
export async function GET(
  _request: Request,
  { params }: { params: { id: string } },
) {
  const accessResult = await getProjectAccess();
  if (accessResult.op !== "ok") return accessResult.response;
  const { supabase, access } = accessResult;
  const cardId = params.id;

  if (!isValidUuid(cardId)) {
    return Response.json({ error: "Invalid card id" }, { status: 400 });
  }

  const { data: row, error } = await supabase
    .from("project_cards")
    .select(
      "*, carrier:users!project_cards_carrier_id_fkey(id, name), creator:users!project_cards_created_by_fkey(name)",
    )
    .eq("id", cardId)
    .single();

  if (error || !row) {
    const code = (error as { code?: string } | null)?.code ?? "";
    if (code === "PGRST116") {
      return Response.json({ error: "Projet introuvable." }, { status: 404 });
    }
    return Response.json({ error: "Could not load the project. Try again." }, { status: 500 });
  }

  const people = new Map<string, ProjectParticipant>(access.participants.map((p) => [p.id, p]));
  const carrierId = row.carrier_id as string | null;

  const card = {
    id: row.id as string,
    title: row.title as string,
    status: row.status as CardDetailPayload["card"]["status"],
    position: Number(row.position),
    carrierId,
    carrierName: carrierId
      ? (row.carrier as { name: string | null } | null)?.name ??
        people.get(carrierId)?.email ??
        null
      : null,
    doneAt: row.done_at as string | null,
    version: row.version as number,
    createdById: row.created_by as string | null,
    createdByName: row.created_by
      ? people.get(row.created_by as string)?.name ?? null
      : null,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };

  // Media blocks carry `sb://` references; readers get fresh signed URLs
  // because the old ones expire within the hour.
  const stored = Array.isArray(row.content) ? (row.content as unknown[]) : [];
  const paths = collectMediaPaths(stored, "project-files");
  const signedByPath = new Map<string, string>();
  await Promise.all(
    paths.map(async (path) => {
      const { data } = await supabase.storage.from("project-files").createSignedUrl(path, 60 * 60 * 4);
      if (data?.signedUrl) signedByPath.set(path, data.signedUrl);
    }),
  );
  const content = signCanvasContent(stored, (path) => signedByPath.get(path) ?? null, "project-files");

  const payload: CardDetailPayload = { card, content };
  return Response.json(payload, { headers: { "cache-control": "no-store" } });
}
