import * as tz from "./time";
import type {
  ProjectActivityEntry,
  ProjectComment,
  ProjectLevel,
  ProjectHorizon,
  ProjectParticipant,
  ProjectStatus,
  ProjectTask,
  TaskChecklistItem,
  TaskLinkItem,
} from "../types";

/**
 * Pure mappers + input validation between the DB shape and the client DTO.
 * All mutations funnel through validateTaskInput (explicit field allowlist)
 * and validateStatusMove; nothing else is persisted.
 */

type RawTask = Record<string, unknown>;

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function toChecklist(value: unknown): TaskChecklistItem[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((it): it is Record<string, unknown> => !!it && typeof it === "object")
    .slice(0, MAX_CHECKLIST_ITEMS)
    .map((it) => ({
      id: asString(it.id) || crypto.randomUUID?.() || Math.random().toString(36).slice(2, 12),
      label: asString(it.label).slice(0, 500),
      done: it.done === true,
    }))
    .filter((it) => it.label.trim().length > 0);
}

function toLinks(value: unknown): TaskLinkItem[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((it): it is Record<string, unknown> => !!it && typeof it === "object")
    .slice(0, MAX_LINK_ITEMS)
    .map((it) => ({
      id: asString(it.id) || crypto.randomUUID?.() || Math.random().toString(36).slice(2, 12),
      label: asString(it.label).slice(0, 120),
      url: asString(it.url).slice(0, 2000),
    }))
    .filter((it) => it.label.trim().length > 0 && it.url.trim().length > 0);
}

const LEVELS: ProjectLevel[] = ["low", "medium", "high"];
const STATUSES: ProjectStatus[] = ["ideas", "planned", "in_progress", "waiting", "done"];
const HORIZONS: ProjectHorizon[] = ["this_month", "this_quarter", "later"];

export const MAX_CHECKLIST_ITEMS = 50;
export const MAX_LINK_ITEMS = 10;
export const MAX_TITLE = 240;
export const MAX_DESCRIPTION = 20000;
export const MAX_NEXT_ACTION = 2000;
export const MAX_COMMENT = 5000;

/** Maps a project_tasks row (and participant info) to the client DTO. */
export function toTaskDto(row: RawTask, people: Map<string, ProjectParticipant>): ProjectTask {
  const assigneeId = typeof row.assignee_id === "string" ? row.assignee_id : null;
  const createdById = typeof row.created_by === "string" ? row.created_by : null;
  const updatedById = typeof row.updated_by === "string" ? row.updated_by : null;
  const assignee = assigneeId ? people.get(assigneeId) : undefined;
  const createdBy = createdById ? people.get(createdById) : undefined;
  const updatedBy = updatedById ? people.get(updatedById) : undefined;
  return {
    id: row.id as string,
    title: asString(row.title),
    description: asString(row.description),
    status: (STATUSES.includes(row.status as ProjectStatus) ? row.status : "ideas") as ProjectStatus,
    position: typeof row.position === "number" ? row.position : 0,
    assigneeId,
    assigneeName: assignee?.name ?? assignee?.email ?? null,
    isCrossShop: row.is_cross_shop === true,
    locationIds: Array.isArray(row.location_ids) ? (row.location_ids as string[]) : [],
    importance: (LEVELS.includes(row.importance as ProjectLevel) ? row.importance : "medium") as ProjectLevel,
    urgency: (LEVELS.includes(row.urgency as ProjectLevel) ? row.urgency : "medium") as ProjectLevel,
    horizon: (HORIZONS.includes(row.horizon as ProjectHorizon) ? row.horizon : "later") as ProjectHorizon,
    nextAction: asString(row.next_action),
    dueDate: tz.isIsoDate(row.due_date) ? (row.due_date as string) : null,
    followUpDate: tz.isIsoDate(row.follow_up_date) ? (row.follow_up_date as string) : null,
    checklist: toChecklist(row.checklist),
    links: toLinks(row.links),
    archivedAt: typeof row.archived_at === "string" ? row.archived_at : null,
    version: typeof row.version === "number" ? row.version : 1,
    createdById,
    createdByName: createdBy?.name ?? createdBy?.email ?? null,
    createdByNameEmail: createdBy?.email ?? null,
    updatedById,
    updatedByName: updatedBy?.name ?? updatedBy?.email ?? null,
    createdAt: asString(row.created_at, new Date(0).toISOString()),
    updatedAt: asString(row.updated_at, new Date(0).toISOString()),
  };
}

/* ── Input validation (field allowlist) ────────────────────────────────────*/

export interface ValidatedTaskInput {
  title: string;
  description: string;
  assigneeId: string | null;
  isCrossShop: boolean;
  locationIds: string[];
  importance: ProjectLevel;
  urgency: ProjectLevel;
  horizon: ProjectHorizon;
  nextAction: string;
  dueDate: string | null;
  followUpDate: string | null;
  checklist: TaskChecklistItem[];
  links: TaskLinkItem[];
}

export interface InputIssue {
  field: string;
  message: string;
}

/** Strict allowlisted task creation/update input. Unknown fields are ignored. */
export function validateTaskInput(
  input: Record<string, unknown>,
  participants: ProjectParticipant[],
  locationIds: string[],
): { ok: true; value: ValidatedTaskInput } | { ok: false; issues: InputIssue[] } {
  const issues: InputIssue[] = [];
  const participantIds = new Set(participants.map((p) => p.id));
  const locationSet = new Set(locationIds);

  const rawTitle = asString(input.title).trim().replace(/\s+/g, " ");
  if (rawTitle.length === 0) issues.push({ field: "title", message: "Title is required." });
  if (rawTitle.length > MAX_TITLE) issues.push({ field: "title", message: `Title must be at most ${MAX_TITLE} characters.` });

  const description = asString(input.description).slice(0, MAX_DESCRIPTION);
  const nextAction = asString(input.next_action).slice(0, MAX_NEXT_ACTION);

  let assigneeId: string | null = null;
  if (input.assigneeId != null) {
    const candidate = asString(input.assigneeId);
    if (!participantIds.has(candidate)) {
      issues.push({ field: "assigneeId", message: "Assignee must be a participant." });
    } else {
      assigneeId = candidate;
    }
  }

  const isCrossShop = input.isCrossShop === true;
  let locationIdsOut: string[] = [];
  if (Array.isArray(input.locationIds)) {
    const filtered = input.locationIds.filter((id) => typeof id === "string" && locationSet.has(id));
    if (filtered.length !== input.locationIds.length) {
      issues.push({ field: "locationIds", message: "Scope must reference existing shops." });
    } else {
      locationIdsOut = Array.from(new Set(filtered));
    }
  }
  if (!isCrossShop && locationIdsOut.length === 0) {
    issues.push({ field: "scope", message: "Pick at least one shop or Cross-shop." });
  }
  if (isCrossShop && locationIdsOut.length > 0) {
    issues.push({ field: "scope", message: "Cross-shop tasks cannot also reference single shops." });
  }

  const importance = LEVELS.includes(input.importance as ProjectLevel) ? (input.importance as ProjectLevel) : "medium";
  const urgency = LEVELS.includes(input.urgency as ProjectLevel) ? (input.urgency as ProjectLevel) : "medium";
  const horizon = HORIZONS.includes(input.horizon as ProjectHorizon) ? (input.horizon as ProjectHorizon) : "later";

  let dueDate: string | null = null;
  if (input.dueDate != null && input.dueDate !== "") {
    if (!tz.isIsoDate(input.dueDate)) {
      issues.push({ field: "dueDate", message: "Due date must be YYYY-MM-DD." });
    } else {
      dueDate = input.dueDate as string;
    }
  }
  let followUpDate: string | null = null;
  if (input.followUpDate != null && input.followUpDate !== "") {
    if (!tz.isIsoDate(input.followUpDate)) {
      issues.push({ field: "followUpDate", message: "Follow-up date must be YYYY-MM-DD." });
    } else {
      followUpDate = input.followUpDate as string;
    }
  }

  const checklist = toChecklist(input.checklist);
  const links = toLinks(input.links);

  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: {
      title: rawTitle,
      description,
      assigneeId,
      isCrossShop,
      locationIds: locationIdsOut,
      importance,
      urgency,
      horizon,
      nextAction,
      dueDate,
      followUpDate,
      checklist,
      links,
    },
  };
}

/** Map from validated input (camelCase) to the DB row shape (snake_case). */
export function inputToRow(value: ValidatedTaskInput): Record<string, unknown> {
  return {
    title: value.title,
    description: value.description,
    assignee_id: value.assigneeId,
    is_cross_shop: value.isCrossShop,
    location_ids: value.locationIds,
    importance: value.importance,
    urgency: value.urgency,
    horizon: value.horizon,
    next_action: value.nextAction,
    due_date: value.dueDate,
    follow_up_date: value.followUpDate,
    checklist: value.checklist,
    links: value.links,
  };
}

/* ── Comments / activity ─────────────────────────────────────────────────── */

export function toCommentDto(row: RawTask): ProjectComment {
  return {
    id: row.id as string,
    body: asString(row.body),
    authorId: typeof row.author_id === "string" ? row.author_id : null,
    authorName: asString(row.author_name) || null,
    authorEmail: asString(row.author_email) || null,
    createdAt: asString(row.created_at, new Date(0).toISOString()),
  };
}

const ACTIVITY_KINDS = new Set([
  "created", "updated", "archived", "restored", "status", "assignment", "moved", "comment",
]);

export function toActivityDto(row: RawTask): ProjectActivityEntry {
  const kind = ACTIVITY_KINDS.has(row.kind as never) ? (row.kind as ProjectActivityEntry["kind"]) : "updated";
  return {
    id: row.id as string,
    kind,
    actorName: asString(row.actor_name) || null,
    actorEmail: asString(row.actor_email) || null,
    detail: (typeof row.detail === "object" && row.detail !== null ? row.detail : {}) as Record<string, unknown>,
    createdAt: asString(row.created_at, new Date(0).toISOString()),
  };
}

/** Human-readable, per-kind activity sentences for the drawer history. */
export function activitySentence(entry: ProjectActivityEntry): string {
  switch (entry.kind) {
    case "created":
      return `Created the task`;
    case "status":
      return `Moved to ${entry.detail.to_label ?? entry.detail.to ?? "another column"}`;
    case "assignment":
      return `Assigned to ${entry.detail.to ?? "no one"}`;
    case "moved":
      return `Reordered within ${entry.detail.column_label ?? "the column"}`;
    case "archived":
      return `Archived`;
    case "restored":
      return `Restored`;
    case "comment":
      return `Commented`;
    case "updated":
    default: {
      const changes = Object.keys((entry.detail.changes as Record<string, unknown>) ?? {});
      if (changes.length === 0) return "Edited the task";
      const labels: Record<string, string> = {
        title: "title",
        description: "description",
        importance: "importance",
        urgency: "urgency",
        horizon: "horizon",
        next_action: "next action",
        dueDate: "due date",
        followUpDate: "follow-up date",
        checklist: "checklist",
        links: "links",
        scope: "scope",
      };
      return `Edited ${changes.map((c) => labels[c] ?? c).join(", ")}`;
    }
  }
}
