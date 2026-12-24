/**
 * Peak simultaneous booked visitors — the V4 capacity metric.
 *
 * The blueprint is explicit: capacity shows the *peak simultaneous* guest
 * total, not the sum of every booking intersecting the interval. Sweep over
 * event boundaries inside [startMin, endMin): end before start at the same
 * minute (an ending visit frees its guests for a visit starting then).
 * Cancelled bookings are excluded by the caller.
 */

export interface CapacitySource {
  /** Minutes-of-day (Bangkok wall clock), booking start. */
  startMin: number;
  /** Minutes-of-day, booking end (start + duration). */
  endMin: number;
  partySize: number;
  status: string;
}

/** Maximum concurrent guest total over [startMin, endMin). */
export function peakSimultaneousGuests(sources: CapacitySource[], startMin: number, endMin: number): number {
  interface Boundary { at: number; delta: number }
  const boundaries: Boundary[] = [];
  for (const s of sources) {
    if (s.status !== "confirmed") continue;
    // Clip to the requested interval; require actual overlap.
    const from = Math.max(s.startMin, startMin);
    const to = Math.min(s.endMin, endMin);
    if (from >= to) continue;
    boundaries.push({ at: from, delta: s.partySize });
    boundaries.push({ at: to, delta: -s.partySize });
  }
  // Ends before starts at the same minute.
  boundaries.sort((a, b) => a.at - b.at || a.delta - b.delta);
  let current = 0;
  let peak = 0;
  for (const b of boundaries) {
    current += b.delta;
    if (current > peak) peak = current;
  }
  return peak;
}

export interface CapacityAdvisory {
  /** Existing peak inside the requested interval (excluding the edited record). */
  existingPeak: number;
  /** existingPeak + the requested party size. */
  projectedPeak: number;
  /** true only when a configured indicative limit exists and is exceeded. */
  aboveLimit: boolean;
  limit: number | null;
}

export function capacityAdvisory(
  sources: CapacitySource[],
  startMin: number,
  endMin: number,
  partySize: number,
  limit: number | null,
): CapacityAdvisory {
  const existingPeak = peakSimultaneousGuests(sources, startMin, endMin);
  const projectedPeak = existingPeak + partySize;
  return {
    existingPeak,
    projectedPeak,
    aboveLimit: limit !== null && projectedPeak > limit,
    limit,
  };
}
