import { getProjectAccess, isValidUuid } from "@/modules/projects/lib/guard";
import { toTaskDto } from "@/modules/projects/lib/adapter";
import { writeTaskActivity } from "@/modules/projects/lib/activity";
import { STATUS_LABELS, type ProjectParticipant } from "@/modules/projects/types";

/**
 * POST /api/projects/tasks/[id]/move — the ONLY sanctioned way to change a
 * task's column / order. Delegates ordering to the atomic RPC project_task_move
 * (single transaction, optimistic concurrency on the moved row, canonical
 * positions computed server-side so hidden tasks are never scrambled).
 *
 * Body: { version, status, mode: "append" | "top" | "after", afterId? }
 */

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const accessResult = await getProjectAccess();
  if (accessResult.op !== "ok") return accessResult.response;
  const { supabase, access } = accessResult;

  if (!isValidUuid(params.id)) {
    return Response.json({ error: "Invalid task id." }, { status: 400 });
  }

  let body: {
    version?: unknown;
    status?: unknown;
    mode?: unknown;
    afterId?: unknown;
  } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const sentVersion = body.version;
  if (typeof sentVersion !== "number" || !Number.isInteger(sentVersion) || sentVersion < 1) {
    return Response.json({ error: "Missing task version." }, { status: 400 });
  }
  const status = typeof body.status === "string" ? body.status : null;
  if (!status || !["ideas", "planned", "in_progress", "waiting", "done"].includes(status)) {
    return Response.json({ error: "Invalid column." }, { status: 400 });
  }
  const mode = typeof body.mode === "string" ? body.mode : "after";
  if (!["append", "top", "after", "before"].includes(mode)) {
    return Response.json({ error: "Invalid move mode." }, { status: 400 });
  }
  if ((mode === "after" || mode === "before") && (typeof body.afterId !== "string" || !isValidUuid(body.afterId as string))) {
    return Response.json({ error: "Missing reference task." }, { status: 400 });
  }
  const afterId = mode === "after" || mode === "before" ? (body.afterId as string) : null;

  // Pre-read for the activity record + fast conflict feedback (the RPC still
  // verifies the version atomically).
  const { data: prevRow } = await supabase
    .from("project_tasks")
    .select("status, version, archived_at")
    .eq("id", params.id)
    .single();
  if (!prevRow) {
    return Response.json({ error: "Task not found." }, { status: 404 });
  }
  const prevStatus = (prevRow as { status: string }).status;

  const { data: rpcResult, error: rpcError } = await supabase.rpc("project_task_move", {
    p_task_id: params.id,
    p_version: sentVersion,
    p_status: status,
    p_mode: mode,
    p_after_id: afterId,
    p_actor_id: access.user.id,
  });

  if (rpcError) {
    return Response.json({ error: "Could not move the task. Try again." }, { status: 500 });
  }
  const outcome = rpcResult as string;
  if (outcome === "conflict") {
    const { data: current } = await supabase
      .from("project_tasks")
      .select("*")
      .eq("id", params.id)
      .single();
    const people = new Map<string, ProjectParticipant>(access.participants.map((p) => [p.id, p]));
    return Response.json(
      { error: "Version conflict", current: current ? toTaskDto(current as Record<string, unknown>, people) : null },
      { status: 409 },
    );
  }
  if (outcome === "unknown_task") {
    return Response.json({ error: "Task not found." }, { status: 404 });
  }
  if (outcome === "actor_not_allowed") {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  if (outcome !== "ok") {
    return Response.json({ error: "Invalid move." }, { status: 400 });
  }

  const { data: updatedRow } = await supabase
    .from("project_tasks")
    .select("*")
    .eq("id", params.id)
    .single();
  const people = new Map<string, ProjectParticipant>(access.participants.map((p) => [p.id, p]));
  const dto = updatedRow ? toTaskDto(updatedRow as Record<string, unknown>, people) : null;

  if (dto) {
    if (prevStatus !== status) {
      void writeTaskActivity(supabase, access.user, params.id, "status", {
        from: prevStatus,
        to: status,
        to_label: STATUS_LABELS[status as keyof typeof STATUS_LABELS],
      });
    } else {
      void writeTaskActivity(supabase, access.user, params.id, "moved", {
        column: status,
        column_label: STATUS_LABELS[status as keyof typeof STATUS_LABELS],
      });
    }
  }

  return Response.json(
    { task: dto, cursor: dto?.updatedAt ?? new Date().toISOString() },
    { headers: { "cache-control": "no-store" } },
  );
}

export const dynamic = "force-dynamic";
