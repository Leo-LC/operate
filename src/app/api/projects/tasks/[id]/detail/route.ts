import { getProjectAccess } from "@/modules/projects/lib/guard";
import { toCommentDto, toActivityDto } from "@/modules/projects/lib/adapter";
import type { TaskDetailPayload } from "@/modules/projects/types";

/**
 * GET /api/projects/tasks/[id]/detail — comments + compact history, fetched
 * only when the task drawer opens (never shipped with the board).
 */

export async function GET(_request: Request, { params }: { params: { id: string } }) {
  const accessResult = await getProjectAccess();
  if (accessResult.op !== "ok") return accessResult.response;
  const { supabase } = accessResult;

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params.id)) {
    return Response.json({ error: "Invalid task id." }, { status: 400 });
  }

  const [commentsRes, activityRes] = await Promise.all([
    supabase
      .from("project_task_comments")
      .select("*")
      .eq("task_id", params.id)
      .order("created_at", { ascending: true })
      .limit(200),
    supabase
      .from("project_task_activity")
      .select("*")
      .eq("task_id", params.id)
      .order("created_at", { ascending: false })
      .limit(100),
  ]);

  if (commentsRes.error || activityRes.error) {
    return Response.json({ error: "Could not load task details. Try again." }, { status: 500 });
  }

  const payload: TaskDetailPayload = {
    comments: (commentsRes.data ?? []).map((row: Record<string, unknown>) => toCommentDto(row)),
    activity: (activityRes.data ?? []).map((row: Record<string, unknown>) => toActivityDto(row)),
  };
  return Response.json(payload, { headers: { "cache-control": "no-store" } });
}

export const dynamic = "force-dynamic";
