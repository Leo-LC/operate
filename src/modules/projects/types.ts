
/* ── Domain ────────────────────────────────────────────────────────────────── */

export const PROJECT_STATUSES = ["ideas", "planned", "in_progress", "waiting", "done"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const STATUS_LABELS: Record<ProjectStatus, string> = {
  ideas: "Ideas",
  planned: "Planned",
  in_progress: "In progress",
  waiting: "Waiting",
  done: "Done",
};

export const PROJECT_LEVELS = ["low", "medium", "high"] as const;
export type ProjectLevel = (typeof PROJECT_LEVELS)[number];

export const LEVEL_LABELS: Record<ProjectLevel, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
};

export const PROJECT_HORIZONS = ["this_month", "this_quarter", "later"] as const;
export type ProjectHorizon = (typeof PROJECT_HORIZONS)[number];

export const HORIZON_LABELS: Record<ProjectHorizon, string> = {
  this_month: "This month",
  this_quarter: "This quarter",
  later: "Later",
};

/** Checklist item persisted in project_tasks.checklist (JSONB). */
export interface TaskChecklistItem {
  id: string;
  label: string;
  done: boolean;
}

/** Named reference link persisted in project_tasks.links (JSONB). */
export interface TaskLinkItem {
  id: string;
  label: string;
  url: string;
}

export interface AuditSnippet {
  name: string | null;
  email: string | null;
}

/** Task as exposed to the client (never a raw DB row). */
export interface ProjectTask {
  id: string;
  title: string;
  description: string;
  status: ProjectStatus;
  position: number;
  assigneeId: string | null;
  assigneeName: string | null;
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
  archivedAt: string | null;
  version: number;
  createdById: string | null;
  createdByName: string | null;
  createdByNameEmail: string | null;
  updatedById: string | null;
  updatedByName: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectParticipant {
  id: string;
  name: string | null;
  email: string;
}

export interface ProjectLocation {
  id: string;
  name: string;
  slug: string;
  isActive: boolean;
}

export interface ProjectActivityEntry {
  id: string;
  kind: "created" | "updated" | "archived" | "restored" | "status" | "assignment" | "moved" | "comment";
  actorName: string | null;
  actorEmail: string | null;
  detail: Record<string, unknown>;
  createdAt: string;
}

export interface ProjectComment {
  id: string;
  body: string;
  authorId: string | null;
  authorName: string | null;
  authorEmail: string | null;
  createdAt: string;
}

/* ── API payloads ─────────────────────────────────────────────────────────── */

/** GET /api/projects/tasks — full board (or delta when `since` is passed). */
export interface BoardPayload {
  tasks: ProjectTask[];
  participants: ProjectParticipant[];
  locations: ProjectLocation[];
  /** ISO timestamp watermark for the next `since` delta request. */
  cursor: string;
  me: ProjectParticipant;
}

/** GET /api/projects/tasks/[id]/detail — comments + activity, drawer only. */
export interface TaskDetailPayload {
  comments: ProjectComment[];
  activity: ProjectActivityEntry[];
}

/* ── Client-side view models ──────────────────────────────────────────────── */

export interface ProjectsFilters {
  query: string;
  locationIds: string[];
  includeCrossShop: boolean;
  assignee:
    | "me"
    | "unassigned"
    | { participantId: string }
    | null;
  urgency: ProjectLevel | null;
  importance: ProjectLevel | null;
  horizon: ProjectHorizon | null;
  overdueOnly: boolean;
}

export type ProjectsSortMode = "manual" | "due" | "updated";
export type ProjectsViewMode = "board" | "list";

export type TaskMoveMode = "append" | "top" | "after" | "before";
