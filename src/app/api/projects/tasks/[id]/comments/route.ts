import { getProjectAccess } from "@/modules/projects/lib/guard";
import { toCommentDto, MAX_COMMENT } from "@/modules/projects/lib/adapter";
import { writeTaskActivity } from "@/modules/projects/lib/activity";
import type { ProjectParticipant } from "@/modules/projects/types";

/** POST /api/projects/tasks/[id]/comments — add a comment to a task. */

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const accessResult = await getProjectAccess();
  if (accessResult.op !== "ok") return accessResult.response;
  const { supabase, access } = accessResult;

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params.id)) {
    return Response.json({ error: "Invalid task id." }, { status: 400 });
  }

  let body: { body?: unknown } = {};
  try {
    body = (await request.json()) as { body?: unknown };
  } catch {
    return Response.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const text = typeof body.body === "string" ? body.body.trim().slice(0, MAX_COMMENT) : "";
  if (!text) {
    return Response.json({ error: "Write a comment first." }, { status: 400 });
  }

  const { data: taskExists } = await supabase
    .from("project_tasks")
    .select("id")
    .eq("id", params.id)
    .single();
  if (!taskExists) {
    return Response.json({ error: "Task not found." }, { status: 404 });
  }

  const { data, error } = await supabase
    .from("project_task_comments")
    .insert({
      task_id: params.id,
      author_id: access.user.id,
      author_name: access.user.name,
      author_email: access.user.email,
      body: text,
    })
    .select("*")
    .single();

  if (error || !data) {
    return Response.json({ error: "Could not post the comment. Try again." }, { status: 500 });
  }

  void writeTaskActivity(supabase, access.user, params.id, "comment", {
    comment_excerpt: text.slice(0, 80),
  });

  const people = new Map<string, ProjectParticipant>(access.participants.map((p) => [p.id, p]));
  void people; // comment DTO carries denormalized author fields

  return Response.json(
    { comment: toCommentDto(data as Record<string, unknown>) },
    { status: 201, headers: { "cache-control": "no-store" } },
  );
}

export const dynamic = "force-dynamic";
