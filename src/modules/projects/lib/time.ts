/**
 * Calendar-date helpers for the Projects board.
 *
 * Due and follow-up dates are plain calendar dates in shop local time
 * (Asia/Bangkok, UTC+7, no DST). They are stored as `date` and compared to a
 * Bangkok "today" — never to a UTC one, so a task never flips to overdue at
 * 17:00 UTC / midnight Bangkok.
 */

export const OPERATING_TIMEZONE = "Asia/Bangkok";

/** YYYY-MM-DD formatter bound to the operating timezone. */
const tzDayFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: OPERATING_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Calendar date (YYYY-MM-DD) "today" in the operating timezone. */
export function bangkokToday(clock: { now: () => Date } = { now: () => new Date() }): string {
  return tzDayFormatter.format(clock.now());
}

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Days from today to the given calendar date (negative = past). */
export function daysUntil(dateIso: string | null | undefined, todayIso: string): number | null {
  if (!dateIso || !/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) return null;
  const a = Date.parse(`${dateIso}T00:00:00Z`);
  const b = Date.parse(`${todayIso}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((a - b) / 86_400_000);
}

/**
 * Overdue rule: the due (or follow-up — caller decides which) date is strictly
 * before Bangkok today. Done/archived tasks are handled by the caller, which
 * always passes status/state first, so they can never surface as overdue.
 */
export function isOverdue(dateIso: string | null | undefined, todayIso: string): boolean {
  const d = daysUntil(dateIso, todayIso);
  return d !== null && d < 0;
}

/** "3 left", "Today", "2 late"… concise, textual always (never colour only). */
export function dateBadgeText(dateIso: string, todayIso: string, variant: "due" | "followup"): string | null {
  const d = daysUntil(dateIso, todayIso);
  if (d === null) return null;
  const noun = variant === "due" ? "Due" : "Chase";
  if (d === 0) return `${noun} today`;
  if (d < -1) return `${noun} ${-d}d late`;
  if (d === -1) return `${noun} yesterday`;
  if (d === 1) return `${noun} tomorrow`;
  return `${noun} in ${d}d`;
}

/** Nearest relevant date on a card: the earlier of due / follow-up. */
export function nearestRelevantDate(task: {
  dueDate: string | null;
  followUpDate: string | null;
  status?: string;
}): { kind: "due" | "followup"; date: string } | null {
  const hasDue = !!task.dueDate;
  const hasFollow = !!task.followUpDate;
  if (!hasDue && !hasFollow) return null;
  if (!hasDue) return { kind: "followup", date: task.followUpDate as string };
  if (!hasFollow) return { kind: "due", date: task.dueDate as string };
  return task.dueDate! <= task.followUpDate!
    ? { kind: "due", date: task.dueDate as string }
    : { kind: "followup", date: task.followUpDate as string };
}
