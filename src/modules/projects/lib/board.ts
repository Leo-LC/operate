import type {
  ProjectStatus,
  ProjectTask,
  ProjectsFilters,
  ProjectsSortMode,
} from "../types";
import { nearestRelevantDate, dateBadgeText, isOverdue } from "./time";

/**
 * Pure board-side logic: filter evaluation, column grouping and list sorting.
 * Kept free of React so it can be unit-tested.
 *
 * Combined filter categories AND; multiple selected shops match tasks that
 * reference any selected shop, plus (explicitly) Cross-shop tasks when the
 * cross-shop toggle is on.
 */

export interface CardFacts {
  dueText: string | null;
  dueIso: string | null;
  dueKind: "due" | "followup" | null;
  overdue: boolean;
  checklistTotal: number;
  checklistDone: number;
}

/** Card facts used by both views. */
export function computeCardFacts(task: ProjectTask, todayIso: string): CardFacts {
  const relevant =
    task.status === "done" || task.archivedAt
      ? null
      : nearestRelevantDate(task);
  if (!relevant) {
    return {
      dueText: null,
      dueIso: null,
      dueKind: null,
      overdue: false,
      checklistTotal: task.checklist.length,
      checklistDone: task.checklist.filter((c) => c.done).length,
    };
  }
  const text = dateBadgeText(relevant.date, todayIso, relevant.kind);
  const overdue = relevant.kind === "due" && isOverdue(relevant.date, todayIso);
  return {
    dueText: text,
    dueIso: relevant.date,
    dueKind: relevant.kind,
    overdue,
    checklistTotal: task.checklist.length,
    checklistDone: task.checklist.filter((c) => c.done).length,
  };
}

/** True when any filter is set (used to disable manual reordering & show reset). */
export function filtersActive(f: ProjectsFilters): boolean {
  return Boolean(
    f.query.trim() ||
      f.locationIds.length > 0 ||
      !f.includeCrossShop ||
      f.assignee !== null ||
      f.urgency !== null ||
      f.importance !== null ||
      f.horizon !== null ||
      f.overdueOnly,
  );
}

export function filterChips(f: ProjectsFilters, labels: {
  urgency?: string; importance?: string; horizon?: string;
}): Array<{ key: string; label: string }> {
  const chips: Array<{ key: string; label: string }> = [];
  if (f.query.trim()) chips.push({ key: "query", label: `“${f.query.trim()}”` });
  if (f.locationIds.length > 0) chips.push({ key: "locationIds", label: `${f.locationIds.length} shop${f.locationIds.length > 1 ? "s" : ""}` });
  if (!f.includeCrossShop) chips.push({ key: "cross", label: "No cross-shop" });
  if (f.assignee === "me") chips.push({ key: "assignee", label: "Mine" });
  else if (f.assignee === "unassigned") chips.push({ key: "assignee", label: "Unassigned" });
  else if (f.assignee && "participantId" in f.assignee) chips.push({ key: "assignee", label: "Assignee" });
  if (f.urgency) chips.push({ key: "urgency", label: `Urgency: ${f.urgency}` });
  if (f.importance) chips.push({ key: "importance", label: `Importance: ${f.importance}` });
  if (f.horizon) chips.push({ key: "horizon", label: labels.horizon ?? f.horizon });
  if (f.overdueOnly) chips.push({ key: "overdue", label: "Overdue" });
  return chips;
}

/** Applies the filters. AND between categories, OR inside shop selection. */
export function applyFilters(
  tasks: ProjectTask[],
  f: ProjectsFilters,
  context: { meId: string; todayIso: string },
): ProjectTask[] {
  const q = f.query.trim().toLowerCase();
  return tasks.filter((t) => {
    if (t.archivedAt) return false; // archived tasks never surface on the active board
    if (q) {
      const haystack = `${t.title}\n${t.description}\n${t.nextAction}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    if (f.locationIds.length > 0 || !f.includeCrossShop) {
      const shopHit = !f.locationIds.length || t.locationIds.some((id) => f.locationIds.includes(id));
      const crossHit = f.includeCrossShop && t.isCrossShop;
      if (!(shopHit || crossHit)) return false;
    }
    if (f.assignee === "me" && t.assigneeId !== context.meId) return false;
    else if (f.assignee === "unassigned" && t.assigneeId !== null) return false;
    else if (f.assignee && typeof f.assignee === "object" && t.assigneeId !== f.assignee.participantId) return false;
    if (f.urgency && t.urgency !== f.urgency) return false;
    if (f.importance && t.importance !== f.importance) return false;
    if (f.horizon && t.horizon !== f.horizon) return false;
    if (f.overdueOnly) {
      if (t.status === "done" || t.archivedAt) return false;
      const rel = relevantForOverdue(t);
      if (!rel || rel.kind !== "due") return false;
      const d = Date.parse(`${rel.date}T00:00:00Z`);
      const today = Date.parse(`${context.todayIso}T00:00:00Z`);
      if (Number.isNaN(d) || Number.isNaN(today) || d >= today) return false;
    }
    return true;
  });
}

function relevantForOverdue(task: ProjectTask): { kind: "due" | "followup"; date: string } | null {
  if (!task.dueDate) return null;
  return { kind: "due", date: task.dueDate };
}

/** Group non-archived tasks into fixed columns preserving canonical order. */
export function columnTasks(tasks: ProjectTask[], statuses: readonly ProjectStatus[]): Array<{ status: ProjectStatus; tasks: ProjectTask[] }> {
  const groups = new Map<ProjectStatus, ProjectTask[]>(
    statuses.map((s) => [s, [] as ProjectTask[]]),
  );
  for (const t of tasks) {
    if (!t.archivedAt) groups.get(t.status)?.push(t);
  }
  // Canonical order within columns: by position (server-computed), tie-break by updatedAt.
  for (const list of Array.from(groups.values())) {
    list.sort((a: ProjectTask, b: ProjectTask) => a.position - b.position || a.updatedAt.localeCompare(b.updatedAt));
  }
  return statuses.map((status) => ({ status, tasks: groups.get(status) ?? [] }));
}

export function activeTasksOf(tasks: ProjectTask[]): ProjectTask[] {
  return Object.values(tasks).filter((t) => !t.archivedAt);
}

export function archivedTasksOf(tasksDict: Record<string, ProjectTask>): ProjectTask[] {
  return Object.values(tasksDict)
    .filter((t) => t.archivedAt)
    .sort((a, b) => (b.archivedAt ?? "").localeCompare(a.archivedAt ?? ""));
}

/** List view sorting. "manual" keeps canonical column order. */
export function listSortTasks(
  tasks: ProjectTask[],
  mode: ProjectsSortMode,
  statuses: readonly ProjectStatus[],
): ProjectTask[] {
  const copy = [...tasks];
  if (mode === "due") {
    copy.sort((a, b) => {
      const ad = String(a.dueDate ?? "9999-12-31");
      const bd = String(b.dueDate ?? "9999-12-31");
      return ad.localeCompare(bd) || a.title.localeCompare(b.title);
    });
    return copy;
  }
  if (mode === "updated") {
    copy.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return copy;
  }
  // manual: column order first, then canonical rank.
  const idx = statuses.reduce<Record<string, number>>((acc, s, i) => ((acc[s] = i), acc), {});
  copy.sort((a, b) => (idx[a.status] - idx[b.status]) || (a.position - b.position) || a.updatedAt.localeCompare(b.updatedAt));
  return copy;
}
