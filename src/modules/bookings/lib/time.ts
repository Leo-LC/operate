/**
 * Booking time helpers — Bangkok (UTC+7) wall clock.
 *
 * Users type free-form `HH:MM` times; the server stores absolute instants.
 * Thailand has no DST, so `YYYY-MM-DD + HH:MM` ↔ instant is exact via the
 * `+07:00` offset (same trick as `src/lib/dates.ts`). Pure math, no TZ db.
 */

export const HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** "07:30" → 450. Returns null for anything that is not a valid HH:MM. */
export function timeToMinutes(value: string): number | null {
  if (!HHMM_RE.test(value)) return null;
  const [h, m] = value.split(":").map(Number);
  return h * 60 + m;
}

/** 450 → "07:30". Non-negative, may exceed 24h only for internal math. */
export function minutesToTime(total: number): string {
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Bangkok wall-clock date + minutes-of-day → absolute ISO instant. */
export function bangkokInstant(date: string, minutes: number): string {
  const hh = String(Math.floor(minutes / 60)).padStart(2, "0");
  const mm = String(minutes % 60).padStart(2, "0");
  return new Date(`${date}T${hh}:${mm}:00+07:00`).toISOString();
}

/** Absolute instant → { bangkok date, minutes-of-day } for display. */
export function instantToBangkok(iso: string): { date: string; minutes: number } {
  const shifted = new Date(new Date(iso).getTime() + 7 * 3600_000);
  const date = shifted.toISOString().slice(0, 10);
  const minutes = shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
  return { date, minutes };
}

/** Snap minutes-of-day to the given step (default 15), rounding down. */
export function snapMinutes(minutes: number, step = 15): number {
  return Math.max(0, Math.floor(minutes / step) * step);
}

/** "30" → "30 min", "90" → "1 h 30". */
export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  if (m === 0) return `${h} h`;
  return `${h} h ${String(m).padStart(2, "0")}`;
}

/** Loose email check — enough to catch typos without blocking edge cases. */
export function isPlausibleEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}
