import type { SupabaseClient } from "@supabase/supabase-js";
import type { ProjectActivityEntry } from "../types";

interface Actor {
  id: string;
  name: string | null;
  email: string;
}

/** Writes one activity entry, attributed to the actor (name/email snapshot). */
export async function writeTaskActivity(
  supabase: SupabaseClient,
  actor: Actor,
  taskId: string,
  kind: ProjectActivityEntry["kind"],
  detail: Record<string, unknown> = {},
): Promise<void> {
  await supabase.from("project_task_activity").insert({
    task_id: taskId,
    actor_id: actor.id,
    actor_name: actor.name,
    actor_email: actor.email,
    kind,
    detail,
  });
}
