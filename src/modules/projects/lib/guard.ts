import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ProjectLocation, ProjectParticipant } from "../types";

/**
 * Projects access control.
 *
 * The board is a private collaboration space for an explicit list of two
 * participants stored in `project_participants`. It deliberately does NOT
 * reuse the generic owner/admin module bypass: an owner or admin who is not
 * listed as a participant has no access, neither to the API nor indirectly.
 * Every read/mutation (and drawer details) goes through `getProjectAccess`.
 */

interface ProjectsUser {
  id: string;
  name: string | null;
  email: string;
}

export interface ProjectsAccess {
  user: ProjectsUser;
  participants: ProjectParticipant[];
  locations: ProjectLocation[];
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

async function resolveUser(supabase: SupabaseClient, sessionUser: {
  userId?: string;
  email?: string | null;
}): Promise<ProjectsUser | null> {
  // Real platform user required: preview sessions (no DB row, mock id) never
  // resolve to a participant, so they are rejected by construction.
  if (sessionUser.userId && isValidUuid(sessionUser.userId)) {
    const { data } = await supabase
      .from("users")
      .select("id, name, email, global_role")
      .eq("id", sessionUser.userId)
      .single();
    if (data) {
      return { id: data.id, name: data.name, email: data.email };
    }
  }
  if (sessionUser.email) {
    const { data } = await supabase
      .from("users")
      .select("id, name, email")
      .eq("email", sessionUser.email.toLowerCase())
      .single();
    if (data) {
      return { id: data.id, name: data.name, email: data.email };
    }
  }
  return null;
}

/**
 * Authorizes the request session for Projects, returning the current user plus
 * the small metadata shared by all endpoints (participants, active locations).
 */
export async function getProjectAccess(): Promise<
  { op: "unauthorized"; response: Response } | { op: "forbidden"; response: Response } | { op: "unprovisioned"; response: Response } | { op: "ok"; access: ProjectsAccess; supabase: SupabaseClient }
> {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return {
      op: "unauthorized",
      response: Response.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }

  const supabase = getSupabaseServerClient();

  const user = await resolveUser(supabase, session.user);
  if (!user) {
    return {
      op: "forbidden",
      response: Response.json({ error: "Forbidden" }, { status: 403 }),
    };
  }

  // Participant allowlist: exactly the users explicitly granted access. A
  // missing table (environment where the migration is not applied) is a
  // distinct, actionable outcome — never treated as "unauthorized".
  const { data: participantIds, error: participantsError } = await supabase
    .from("project_participants")
    .select("user_id");
  if (participantsError && /relation|schema cache|does not exist|PGRST205|max row/i.test(`${(participantsError as { code?: string }).code ?? ""} ${participantsError.message}`)) {
    return {
      op: "unprovisioned",
      response: Response.json(
        {
          error: "The shared board isn't set up in this environment yet.",
          detail: "Apply the Projects migration (supabase/migrations) then provision project_participants, then reload.",
        },
        { status: 503 },
      ),
    };
  }
  const ids = new Set((participantIds ?? []).map((p) => p.user_id as string));
  if (!ids.has(user.id)) {
    return {
      op: "forbidden",
      response: Response.json({ error: "Forbidden" }, { status: 403 }),
    };
  }

  const [{ data: participantRows }, { data: locationRows }] = await Promise.all([
    supabase.from("users").select("id, name, email").in("id", Array.from(ids)),
    supabase.from("locations").select("id, name, slug, is_active").eq("is_active", true).order("name"),
  ]);

  // Locations referenced by tasks, validated against the organization's
  // active shops. Retired locations stay readable on historical tasks but are
  // not offered for new scope selections.
  const locations: ProjectLocation[] = (locationRows ?? []).map((l) => ({
    id: l.id as string,
    name: l.name as string,
    slug: l.slug as string,
    isActive: l.is_active as boolean,
  }));

  const participants: ProjectParticipant[] = ((participantRows ?? []) as Array<{ id: string; name: string | null; email: string }>)
    .filter((u) => ids.has(u.id))
    .sort((a, b) => a.email.localeCompare(b.email))
    .map((u) => ({ id: u.id, name: u.name, email: u.email }));

  return {
    op: "ok",
    access: { user, participants, locations },
    supabase,
  };
}
