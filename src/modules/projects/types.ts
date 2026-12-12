
/* ── Domain ────────────────────────────────────────────────────────────────── */

export const PROJECT_STATUSES = ["idea", "todo", "doing", "paused", "done"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const STATUS_LABELS: Record<ProjectStatus, string> = {
  idea: "Idée / Projet",
  todo: "À faire",
  doing: "En cours",
  paused: "En pause",
  done: "Terminé",
};

/** A project on the board — one card. Aggregates come from the API, pre-counted. */
export interface ProjectCard {
  id: string;
  title: string;
  status: ProjectStatus;
  position: number;
  carrierId: string | null;
  carrierName: string | null;
  doneAt: string | null;
  version: number;
  createdById: string | null;
  createdByName: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectParticipant {
  id: string;
  name: string | null;
  email: string;
}

/** Validated against locations — kept for the shared access guard. */
export interface ProjectLocation {
  id: string;
  name: string;
  slug: string;
  isActive: boolean;
}

/* ── API payloads ─────────────────────────────────────────────────────────── */

/** GET /api/projects/board — full board. */
export interface BoardPayload {
  cards: ProjectCard[];
  participants: ProjectParticipant[];
  me: ProjectParticipant;
}

/** GET /api/projects/cards/[id]/detail — card + its free-form canvas document. */
export interface CardDetailPayload {
  card: ProjectCard;
  /** BlockNote document (array of blocks). Image/file blocks carry `sb://` URLs. */
  content: unknown;
}

/* ── Client-side view models ──────────────────────────────────────────────── */

/** A drag/keyboard move: target column + which card it lands after (null = end). */
export interface CardMovement {
  status: ProjectStatus;
  afterId: string | null;
}
