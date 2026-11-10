import { getProjectAccess } from "@/modules/projects/lib/guard";
import { toTaskDto, validateTaskInput, inputToRow } from "@/modules/projects/lib/adapter";
import { writeTaskActivity } from "@/modules/projects/lib/activity";
import type { ProjectParticipant } from "@/modules/projects/types";

/**
 * PATCH /api/projects/tasks/[id] — edit an allowlisted task with optimistic
 * concurrency (client sends the version it read; a stale version is rejected
 * with the current state so unsaved input can be preserved for a retry).
 *
 * Status changes and ordering go through project_task_move (see /move).
 */


function shallowEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  const accessResult = await getProjectAccess();
  if (accessResult.op !== "ok") return accessResult.response;
  const { supabase, access } = accessResult;

  if (!isValidTaskId(params.id)) {
    return Response.json({ error: "Invalid task id." }, { status: 400 });
  }

  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const sentVersion = body.version;
  if (typeof sentVersion !== "number" || !Number.isInteger(sentVersion) || sentVersion < 1) {
    return Response.json({ error: "Missing task version." }, { status: 400 });
  }

  const people = new Map<string, ProjectParticipant>(access.participants.map((p) => [p.id, p]));
  const archivedInput =
    body.archived === true ? true : body.archived === false ? false : undefined;
  if (body.status !== undefined) {
    return Response.json({ error: "Use the board to change the column." }, { status: 400 });
  }

  // Current row (also carries the version we must match atomically).
  const { data: prevRow } = await supabase
    .from("project_tasks")
    .select("*")
    .eq("id", params.id)
    .single();
  if (!prevRow) {
    return Response.json({ error: "Task not found." }, { status: 404 });
  }
  const prevDto = toTaskDto(prevRow as Record<string, unknown>, people);
  if ((prevRow as { version?: unknown }).version !== sentVersion) {
    return Response.json(
      { error: "Version conflict", current: prevDto },
      { status: 409 },
    );
  }

  // Validate the full allowlisted field set (drawer sends complete state).
  const input: Record<string, unknown> = {
    title: prevDto.title,
    description: prevDto.description,
    assigneeId: prevDto.assigneeId,
    isCrossShop: prevDto.isCrossShop,
    locationIds: prevDto.locationIds,
    importance: prevDto.importance,
    urgency: prevDto.urgency,
    horizon: prevDto.horizon,
    nextAction: prevDto.nextAction,
    dueDate: prevDto.dueDate,
    followUpDate: prevDto.followUpDate,
    checklist: prevDto.checklist,
    links: prevDto.links,
  };
  for (const key of [
    "title", "description", "assigneeId", "isCrossShop", "locationIds", "importance",
    "urgency", "horizon", "nextAction", "dueDate", "followUpDate", "checklist", "links",
  ]) {
    if (body[key] !== undefined) input[key] = body[key];
  }

  const validated = validateTaskInput(
    input as Record<string, unknown>,
    access.participants,
    access.locations.map((l) => l.id),
  );
  if (!validated.ok) {
    return Response.json(
      { error: validated.issues[0]?.message ?? "Invalid input.", issues: validated.issues },
      { status: 400 },
    );
  }

  const rowUpdate = inputToRow(validated.value) as Record<string, unknown>;
  if (archivedInput === true) rowUpdate.archived_at = new Date().toISOString();
  if (archivedInput === false) rowUpdate.archived_at = null;
  rowUpdate.version = sentVersion + 1;
  rowUpdate.updated_by = access.user.id;
  rowUpdate.updated_at = new Date().toISOString();

  const { data, error } = await supabase
    .from("project_tasks")
    .update(rowUpdate)
    .eq("id", params.id)
    .eq("version", sentVersion)
    .select("*")
    .single();

  if (error || !data) {
    // A concurrent write lost the race — re-read and report the honest state.
    const { data: current } = await supabase
      .from("project_tasks")
      .select("*")
      .eq("id", params.id)
      .single();
    if (!current) return Response.json({ error: "Task not found." }, { status: 404 });
    return Response.json(
      { error: "Version conflict", current: toTaskDto(current as Record<string, unknown>, people) },
      { status: 409 },
    );
  }

  // Compact history: assignment + important field changes.
  const detail: Record<string, unknown> = {};
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  const add = (key: string, from: unknown, to: unknown, ignore: (v: unknown) => unknown = (v) => v) => {
    const f = ignore(from);
    const t = ignore(to);
    if (!shallowEqual(f, t)) changes[key] = { from: f, to: t };
  };
  add("title", prevDto.title, validated.value.title);
  add("description", prevDto.description, validated.value.description);
  add("importance", prevDto.importance, validated.value.importance);
  add("urgency", prevDto.urgency, validated.value.urgency);
  add("horizon", prevDto.horizon, validated.value.horizon);
  add("next_action", prevDto.nextAction, validated.value.nextAction);
  add("dueDate", prevDto.dueDate, validated.value.dueDate);
  add("followUpDate", prevDto.followUpDate, validated.value.followUpDate);
  add("checklist", prevDto.checklist, validated.value.checklist as unknown[]);
  add("links", prevDto.links, validated.value.links as unknown[]);
  add("assignee", prevDto.assigneeId, validated.value.assigneeId);
  const prevScope = prevDto.isCrossShop ? "Cross-shop" : prevDto.locationIds.join(",");
  const newScope = validated.value.isCrossShop ? "Cross-shop" : validated.value.locationIds.join(",");
  add("scope", prevScope, newScope);
  if (Object.keys(changes).length > 0) detail.changes = changes;

  void writeTaskActivity(supabase, access.user, params.id, "updated", detail);
  if (archivedInput === true) void writeTaskActivity(supabase, access.user, params.id, "archived");
  if (archivedInput === false) void writeTaskActivity(supabase, access.user, params.id, "restored");

  const dto = toTaskDto(data as Record<string, unknown>, people);
  return Response.json(
    { task: dto, cursor: dto.updatedAt },
    { headers: { "cache-control": "no-store" } },
  );
}

function isValidTaskId(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}

export const dynamic = "force-dynamic";
