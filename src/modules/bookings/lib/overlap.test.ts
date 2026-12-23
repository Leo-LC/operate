import { describe, expect, it } from "vitest";
import { overlapMinutes, overlapSummary, type OverlapSource } from "./overlap";

const src = (startMin: number, endMin: number, partySize = 2, status = "confirmed"): OverlapSource => ({
  startMin,
  endMin,
  partySize,
  status,
});

describe("overlapMinutes", () => {
  it("computes partial overlaps", () => {
    expect(overlapMinutes(600, 630, 615, 645)).toBe(15);
    expect(overlapMinutes(600, 630, 630, 660)).toBe(0); // touching, no overlap
    expect(overlapMinutes(600, 630, 590, 700)).toBe(30); // contained
  });
});

describe("overlapSummary", () => {
  it("counts only confirmed bookings that intersect the interval", () => {
    const sources = [src(600, 630, 2), src(615, 660, 4), src(700, 730, 3), src(605, 620, 2, "cancelled")];
    // Interval 10:00–10:45 (600–645)
    expect(overlapSummary(sources, 600, 645)).toEqual({ count: 2, guests: 6 });
  });

  it("returns zero for an empty day", () => {
    expect(overlapSummary([], 600, 630)).toEqual({ count: 0, guests: 0 });
  });
});
