/**
 * Overlap math for the projected guest totals.
 *
 * Two bookings overlap when their [start, end) intervals intersect — partial
 * overlaps count. Cancelled bookings are excluded; walk-ins never enter the
 * calculation (they are not recorded as bookings).
 */

export interface OverlapSource {
  /** Start of the booking, minutes-of-day (Bangkok wall clock). */
  startMin: number;
  /** End of the booking, minutes-of-day. */
  endMin: number;
  partySize: number;
  status: string;
}

export interface OverlapSummary {
  /** Bookings (parties) overlapping the interval. */
  count: number;
  /** Summed party sizes — the projected guest total. */
  guests: number;
}

/** Length of the intersection of two [start, end) intervals in minutes. */
export function overlapMinutes(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
  return Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));
}

/**
 * Projected totals for [startMin, endMin) across `sources`.
 * `excludeId`-style filtering (e.g. the booking being edited) is the caller's
 * job — pass the list already reduced.
 */
export function overlapSummary(
  sources: OverlapSource[],
  startMin: number,
  endMin: number,
): OverlapSummary {
  let count = 0;
  let guests = 0;
  for (const s of sources) {
    if (s.status !== "confirmed") continue;
    if (overlapMinutes(s.startMin, s.endMin, startMin, endMin) <= 0) continue;
    count += 1;
    guests += s.partySize;
  }
  return { count, guests };
}
