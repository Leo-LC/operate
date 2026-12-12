import type { ProjectCard, ProjectStatus } from "../types";
import { PROJECT_STATUSES } from "../types";

/**
 * Pure board logic: column grouping and gap-based positioning.
 * Positions are ascending ranks within a column (lower = higher visually).
 * The client treats a column as a plain ordered array; positions only matter
 * server-side where moves compute midpoints between neighbours.
 */

/** Group cards into the fixed columns, position-ordered within each. */
export function columnCards(
  cards: ProjectCard[],
  statuses: readonly ProjectStatus[] = PROJECT_STATUSES,
): Record<ProjectStatus, ProjectCard[]> {
  const columns: Record<ProjectStatus, ProjectCard[]> = {
    idea: [],
    todo: [],
    doing: [],
    paused: [],
    done: [],
  };
  for (const card of cards) {
    if (statuses.includes(card.status)) columns[card.status].push(card);
  }
  for (const status of statuses) {
    columns[status].sort(compareCards);
  }
  return columns;
}

export function compareCards(a: ProjectCard, b: ProjectCard): number {
  if (a.position !== b.position) return a.position - b.position;
  return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1;
}

/** Top of a column: below the current minimum by one healthy gap. */
export function positionTop(cards: { position: number }[]): number {
  if (cards.length === 0) return 1024;
  return Math.min(...cards.map((c) => c.position)) - 1024;
}

/**
 * Position that lands the moved card right after `afterId` (or at the end).
 * The cards passed must already exclude the moving card and belong to the
 * target column, position-sorted.
 */
export function positionAfter(
  cards: Array<{ id: string; position: number }>,
  afterId: string | null,
): number {
  if (cards.length === 0) return 1024;
  if (afterId === null) {
    return Math.max(...cards.map((c) => c.position)) + 1024;
  }
  const index = cards.findIndex((c) => c.id === afterId);
  if (index === -1) return positionAfter(cards, null);
  const prev = cards[index].position;
  const next = index + 1 < cards.length ? cards[index + 1].position : prev + 1024;
  return (prev + next) / 2;
}

/**
 * True when positions inside a column have collapsed so tight that repeated
 * midpoints would run out of float precision — the caller renormalizes the
 * whole column to 1..n (order preserved).
 */
export function needsRenormalize(positions: number[]): boolean {
  const sorted = [...positions].sort((a, b) => a - b);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] - sorted[i - 1] < 0.01) return true;
  }
  return false;
}
