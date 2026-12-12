import { getProjectAccess } from "@/modules/projects/lib/guard";
import { positionTop } from "@/modules/projects/lib/board";
import { fetchBoardCards } from "@/modules/projects/lib/server-data";
import type { BoardPayload, ProjectParticipant } from "@/modules/projects/types";

/**
 * GET  /api/projects/board → full board, pre-counted
 * POST /api/projects/board → create a project card (title only; starts in À faire)
 */

export async function GET() {
  const accessResult = await getProjectAccess();
  if (accessResult.op !== "ok") return accessResult.response;
  const { supabase, access } = accessResult;

  const people = new Map<string, ProjectParticipant>(access.participants.map((p) => [p.id, p]));

  let cards;
  try {
    cards = await fetchBoardCards(supabase, people);
  } catch {
    return Response.json({ error: "Could not load the board. Try again." }, { status: 500 });
  }

  const me: ProjectParticipant | undefined = access.participants.find((p) => p.id === access.user.id);
  const payload: BoardPayload = { cards, participants: access.participants, me: me ?? access.user };
  return Response.json(payload, { headers: { "cache-control": "no-store" } });
}

export async function POST(request: Request) {
  const accessResult = await getProjectAccess();
  if (accessResult.op !== "ok") return accessResult.response;
  const { supabase, access } = accessResult;

  let body: { title?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (title.length < 1 || title.length > 200) {
    return Response.json({ error: "Le titre doit contenir entre 1 et 200 caractères." }, { status: 400 });
  }

  const { data: existing, error: existingError } = await supabase
    .from("project_cards")
    .select("position")
    .eq("status", "todo");
  if (existingError) {
    return Response.json({ error: "Could not create the project. Try again." }, { status: 500 });
  }

  const { data: row, error } = await supabase
    .from("project_cards")
    .insert({
      title,
      status: "todo",
      position: positionTop(existing ?? []),
      created_by: access.user.id,
      updated_at: new Date().toISOString(),
    })
    .select("*")
    .single();

  if (error || !row) {
    return Response.json({ error: "Could not create the project. Try again." }, { status: 500 });
  }

  const dto = {
    id: row.id as string,
    title: row.title as string,
    status: row.status as "todo",
    position: Number(row.position),
    carrierId: row.carrier_id as string | null,
    carrierName: null,
    doneAt: row.done_at as string | null,
    version: row.version as number,
    createdById: row.created_by as string | null,
    createdByName: access.user.name,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
  return Response.json({ card: dto }, { status: 201 });
}
