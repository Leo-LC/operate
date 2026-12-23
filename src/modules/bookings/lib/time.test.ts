import { describe, expect, it } from "vitest";
import {
  HHMM_RE,
  bangkokInstant,
  formatDuration,
  instantToBangkok,
  isPlausibleEmail,
  minutesToTime,
  snapMinutes,
  timeToMinutes,
} from "./time";

describe("timeToMinutes / minutesToTime", () => {
  it("parses valid HH:MM", () => {
    expect(timeToMinutes("00:00")).toBe(0);
    expect(timeToMinutes("07:30")).toBe(450);
    expect(timeToMinutes("23:59")).toBe(1439);
    expect(minutesToTime(450)).toBe("07:30");
    expect(minutesToTime(0)).toBe("00:00");
  });

  it("rejects invalid times", () => {
    expect(timeToMinutes("24:00")).toBeNull();
    expect(timeToMinutes("7:30")).toBeNull();
    expect(timeToMinutes("ab:cd")).toBeNull();
    expect(HHMM_RE.test("07:5")).toBe(false);
  });
});

describe("bangkokInstant / instantToBangkok", () => {
  it("converts Bangkok wall time to the correct UTC instant", () => {
    // 07:00 Bangkok = 00:00 UTC
    expect(bangkokInstant("2026-12-23", 420)).toBe("2026-12-23T00:00:00.000Z");
  });

  it("round-trips", () => {
    const iso = bangkokInstant("2026-12-23", 615); // 10:15
    expect(instantToBangkok(iso)).toEqual({ date: "2026-12-23", minutes: 615 });
  });

  it("keeps the Bangkok date across midnight UTC", () => {
    // 00:30 Bangkok on the 24th is 17:30 UTC on the 23rd
    const iso = bangkokInstant("2026-12-24", 30);
    expect(instantToBangkok(iso)).toEqual({ date: "2026-12-24", minutes: 30 });
  });
});

describe("snapMinutes", () => {
  it("rounds down to the step", () => {
    expect(snapMinutes(447)).toBe(435);
    expect(snapMinutes(450)).toBe(450);
    expect(snapMinutes(-5)).toBe(0);
  });
});

describe("formatDuration", () => {
  it("formats common durations", () => {
    expect(formatDuration(30)).toBe("30 min");
    expect(formatDuration(60)).toBe("1 h");
    expect(formatDuration(90)).toBe("1 h 30");
    expect(formatDuration(120)).toBe("2 h");
  });
});

describe("isPlausibleEmail", () => {
  it("accepts normal addresses and rejects obvious typos", () => {
    expect(isPlausibleEmail("fah@example.com")).toBe(true);
    expect(isPlausibleEmail("no-email")).toBe(false);
    expect(isPlausibleEmail("a@b")).toBe(false);
    expect(isPlausibleEmail("")).toBe(false);
  });
});
