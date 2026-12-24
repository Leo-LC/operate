import { describe, expect, it } from "vitest";
import { peakSimultaneousGuests, capacityAdvisory } from "./capacity";
import { assignLanes, connectedGroups, type BookingLike } from "./groups";

const src = (id: string, startMin: number, endMin: number, partySize: number, status = "confirmed"): BookingLike & { partySize: number } => ({
  id,
  startMin,
  endMin,
  partySize,
  status,
});

// Blueprint seed: Chiang Mai, Mia 14:15–14:45 (6), Ravi 14:30–15:00 (3),
// Sarah 14:30–15:00 (4), Niko 14:30–15:00 (2), Elena 14:45–15:15 (5).
const SEED: (BookingLike & { partySize: number })[] = [
  src("mia", 855, 885, 6),
  src("ravi", 870, 900, 3),
  src("sarah", 870, 900, 4),
  src("niko", 870, 900, 2),
  src("elena", 885, 915, 5),
];

describe("peakSimultaneousGuests", () => {
  it("matches the blueprint seed: peak 15 at 14:30–14:45, not the sum", () => {
    // 14:15 = 855, 14:45 = 885, 15:15 = 915
    expect(peakSimultaneousGuests(SEED, 855, 885)).toBe(15);
  });

  it("ends before starts at the same minute free their guests", () => {
    // At 14:45 Mia (6) ends and Elena (5) begins: peak over 14:45–15:15 is 14.
    expect(peakSimultaneousGuests(SEED, 885, 915)).toBe(14);
  });

  it("ignores cancelled bookings", () => {
    // Isolated cancelled booking: 0 if excluded, 99 if counted.
    const onlyCancelled = [src("ghost", 1000, 1030, 99, "cancelled")];
    expect(peakSimultaneousGuests(onlyCancelled, 1000, 1030)).toBe(0);
  });

  it("returns 0 for an empty interval", () => {
    expect(peakSimultaneousGuests(SEED, 1000, 1010)).toBe(0);
  });
});

describe("capacityAdvisory", () => {
  it("projects existing peak + party size (blueprint: 15 existing, new 4 → 19)", () => {
    const adv = capacityAdvisory(SEED, 855, 885, 4, 12);
    expect(adv.existingPeak).toBe(15);
    expect(adv.projectedPeak).toBe(19);
    expect(adv.aboveLimit).toBe(true);
  });

  it("never warns without a configured limit", () => {
    expect(capacityAdvisory(SEED, 855, 885, 4, null).aboveLimit).toBe(false);
  });
});

describe("connectedGroups", () => {
  it("groups transitively overlapping bookings and computes peak", () => {
    const groups = connectedGroups(SEED);
    expect(groups).toHaveLength(1);
    expect(groups[0].bookings.map((b) => b.id).sort()).toEqual(["elena", "mia", "niko", "ravi", "sarah"]);
    expect(groups[0].startMin).toBe(855);
    expect(groups[0].endMin).toBe(915);
    expect(groups[0].peakGuests).toBe(15);
    expect(groups[0].confirmedCount).toBe(5);
  });

  it("separates bookings that do not overlap", () => {
    const two = [src("a", 540, 570, 2), src("b", 600, 630, 3)];
    expect(connectedGroups(two)).toHaveLength(2);
  });

  it("treats back-to-back as separate groups", () => {
    expect(connectedGroups([src("a", 540, 570, 2), src("b", 570, 600, 3)])).toHaveLength(2);
  });
});

describe("assignLanes", () => {
  it("puts same-start bookings in different lanes", () => {
    const lanes = assignLanes(SEED);
    const laneOf = (id: string) => lanes.get(id)!.lane;
    expect(laneOf("ravi")).not.toBe(laneOf("sarah"));
    expect(laneOf("ravi")).not.toBe(laneOf("niko"));
    expect(laneOf("sarah")).not.toBe(laneOf("niko"));
  });

  it("reuses a lane freed by a back-to-back booking (Mia → Elena at 14:45)", () => {
    const lanes = assignLanes(SEED);
    expect(lanes.get("elena")!.lane).toBe(lanes.get("mia")!.lane);
  });

  it("reports a consistent laneTotal per component", () => {
    const lanes = assignLanes(SEED);
    for (const b of SEED) expect(lanes.get(b.id)!.laneTotal).toBe(4);
  });

  it("keeps non-overlapping bookings in their own single-lane components", () => {
    const lanes = assignLanes([src("a", 540, 570, 2), src("b", 600, 630, 3)]);
    expect(lanes.get("a")).toEqual({ id: "a", lane: 0, laneTotal: 1 });
    expect(lanes.get("b")).toEqual({ id: "b", lane: 0, laneTotal: 1 });
  });
});
