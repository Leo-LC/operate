/**
 * Connected-group layout for the calendar (V4 B01/B20).
 *
 * Overlaps are normal, not conflicts. Bookings that transitively overlap form
 * a connected component: the calendar renders small components as independent
 * cards in lanes, and compacts components with 3+ confirmed bookings into a
 * single block ("5 bookings · peak guests") that opens the group drawer.
 * Peak is the maximum simultaneous guest total across the component span —
 * never the sum over the whole span.
 */

import type { CapacitySource } from "./capacity";
import { peakSimultaneousGuests } from "./capacity";

export interface BookingLike extends CapacitySource {
  id: string;
}

export interface LaneAssignment {
  id: string;
  /** Zero-based visual lane within the component. */
  lane: number;
  /** Maximum concurrent lane count across the component. */
  laneTotal: number;
}

export interface BookingGroup<T extends BookingLike> {
  bookings: T[];
  /** Earliest start / latest end across the component (minutes-of-day). */
  startMin: number;
  endMin: number;
  /** Maximum simultaneous guest total across the component span. */
  peakGuests: number;
  confirmedCount: number;
}

/** Transitive overlap components over confirmed bookings. */
export function connectedGroups<T extends BookingLike>(bookings: T[]): BookingGroup<T>[] {
  const confirmed = bookings.filter((b) => b.status === "confirmed");
  const sorted = [...confirmed].sort((a, b) => a.startMin - b.startMin);
  const groups: BookingGroup<T>[] = [];
  let current: T[] = [];
  let currentEnd = -Infinity;

  const flush = () => {
    if (current.length === 0) return;
    const startMin = Math.min(...current.map((b) => b.startMin));
    const endMin = Math.max(...current.map((b) => b.endMin));
    groups.push({
      bookings: [...current],
      startMin,
      endMin,
      peakGuests: peakSimultaneousGuests(current, startMin, endMin),
      confirmedCount: current.length,
    });
    current = [];
    currentEnd = -Infinity;
  };

  for (const b of sorted) {
    if (current.length > 0 && b.startMin >= currentEnd) flush();
    current.push(b);
    currentEnd = Math.max(currentEnd, b.endMin);
  }
  flush();
  return groups;
}

/**
 * Interval partitioning per connected component: sort by start, free lanes
 * whose end <= next start (back-to-back bookings share a lane), allocate the
 * lowest free lane. All bookings participate (cancelled included — they stay
 * individually visible, dimmed), so cards never cover each other.
 */
export function assignLanes<T extends BookingLike>(bookings: T[]): Map<string, LaneAssignment> {
  const out = new Map<string, LaneAssignment>();
  const sorted = [...bookings].sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);

  let laneEnds: number[] = [];
  let members: T[] = [];

  const closeComponent = () => {
    const total = laneEnds.length;
    for (const b of members) {
      const a = out.get(b.id)!;
      out.set(b.id, { ...a, laneTotal: total });
    }
    laneEnds = [];
    members = [];
  };

  for (const b of sorted) {
    if (members.length > 0 && b.startMin >= Math.max(...laneEnds)) {
      closeComponent();
    }
    // Free ended lanes (end <= start frees the lane for back-to-back).
    for (let i = 0; i < laneEnds.length; i++) {
      if (laneEnds[i] <= b.startMin) laneEnds[i] = -Infinity;
    }
    let lane = laneEnds.findIndex((e) => e === -Infinity);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(b.endMin);
    } else {
      laneEnds[lane] = b.endMin;
    }
    out.set(b.id, { id: b.id, lane, laneTotal: 0 });
    members.push(b);
  }
  closeComponent();
  return out;
}
