import { getProjectAccess } from "@/modules/projects/lib/guard";
import { toTaskDto, validateTaskInput, inputToRow } from "@/modules/projects/lib/adapter";
import { writeTaskActivity } from "@/modules/projects/lib/activity";
import type { BoardPayload, ProjectParticipant } from "@/modules/projects/types";

/**
 * GET  /api/projects/tasks            → full board + metadata (one request)
 * GET  /api/projects/tasks?since=ISO  → lightweight delta poll (changed tasks)
 * POST /api/projects/tasks            → create task
 */

export async function GET(request: Request) {
  const accessResult = await getProjectAccess();
  if (accessResult.op !== "ok") return accessResult.response;
  const { supabase, access } = accessResult;

  const url = new URL(request.url);
  const since = url.searchParams.get("since");
  if (since && !/^\d{4}-\d{2}-\d{2}T/.test(since)) {
    return Response.json({ error: "Invalid `since` parameter." }, { status: 400 });
  }

  let query = supabase.from("project_tasks").select("*").order("position").order("created_at");
  if (since) query = query.gt("updated_at", since).limit(200);
  else query = query.limit(1000);

  const { data, error } = await query;

  if (error) {
    return Response.json({ error: "Could not load the board. Try again." }, { status: 500 });
  }

  const people = new Map<string, ProjectParticipant>(access.participants.map((p) => [p.id, p]));
  const tasks = (data ?? []).map((row: Record<string, unknown>) => toTaskDto(row, people));

  // Watermark: max updated_at among returned tasks (or the previous cursor so
  // empty delta responses never regress).
  let cursor = since ?? new Date().toISOString();
  for (const t of tasks) {
    if (t.updatedAt > cursor) cursor = t.updatedAt;
  }

  const payload: BoardPayload = {
    tasks,
    participants: access.participants,
    locations: access.locations,
    cursor,
    me: { id: access.user.id, name: access.user.name, email: access.user.email },
  };
  return Response.json(payload, { headers: { "cache-control": "no-store" } });
}

export async function POST(request: Request) {
  const accessResult = await getProjectAccess();
  if (accessResult.op !== "ok") return accessResult.response;
  const { supabase, access } = accessResult;

  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const validated = validateTaskInput(body, access.participants, access.locations.map((l) => l.id));
  if (!validated.ok) {
    return Response.json(
      { error: validated.issues[0]?.message ?? "Invalid input.", issues: validated.issues },
      { status: 400 },
    );
  }

  // Destination column (Ideas by default; create into a given status column).
  const allowedStatuses = ["ideas", "planned", "in_progress", "waiting", "done"];
  const rawStatus = typeof body.status === "string" ? body.status : "ideas";
  const status = allowedStatuses.includes(rawStatus) ? rawStatus : "ideas";

  const { data: col } = await supabase
    .from("project_tasks")
    .select("position")
    .eq("status", status)
    .is("archived_at", null)
    .order("position", { ascending: false })
    .limit(1);

  const nextPosition =
    col && col.length > 0 && typeof col[0].position === "number" ? col[0].position + 1 : 1;

  const { data, error } = await supabase
    .from("project_tasks")
    .insert({
      ...inputToRow(validated.value),
      status,
      position: nextPosition,
      version: 1,
      created_by: access.user.id,
      updated_by: access.user.id,
    })
    .select("*")
    .single();

  if (error || !data) {
    return Response.json({ error: "Could not create the task. Try again." }, { status: 500 });
  }

  void writeTaskActivity(supabase, access.user, data.id as string, "created", {
    title: validated.value.title,
  });

  const people = new Map<string, ProjectParticipant>(access.participants.map((p) => [p.id, p]));
  const dto = toTaskDto(data as Record<string, unknown>, people);
  return Response.json(
    { task: dto, cursor: dto.updatedAt },
    { status: 201, headers: { "cache-control": "no-store" } },
  );
}

export const dynamic = "force-dynamic";
