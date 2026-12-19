import { describe, expect, it } from "vitest";
import { planDatesForStore, taskKey } from "./sync-plan";

const TODAY = "2026-12-19";
const YESTERDAY = "2026-12-18";
const D2 = "2026-12-17";
const D3 = "2026-12-16";

function base(overrides: Partial<Parameters<typeof planDatesForStore>[0]> = {}): Parameters<typeof planDatesForStore>[0] {
  return {
    requestedDates: [TODAY, YESTERDAY],
    bangkokToday: TODAY,
    force: false,
    manualExplicit: false,
    existingSnap: new Set(),
    existingShifts: new Set(),
    existingSales: new Set(),
    existingReceipts: new Set(),
    ...overrides,
  };
}

describe("planDatesForStore", () => {
  it("force returns the requested dates untouched", () => {
    const out = planDatesForStore(base({ force: true }));
    expect(out).toEqual([TODAY, YESTERDAY]);
  });

  it("manual explicit small request (owner picked exact dates) is not expanded", () => {
    const out = planDatesForStore(base({ manualExplicit: true, existingSnap: new Set([TODAY, YESTERDAY]), existingShifts: new Set([TODAY, YESTERDAY]), existingSales: new Set([TODAY, YESTERDAY]), existingReceipts: new Set([TODAY, YESTERDAY]) }));
    expect(out).toEqual([TODAY, YESTERDAY]);
  });

  it("stale store (no shifts) over a routine J/J-1 window catches up the last 7 days", () => {
    const out = planDatesForStore(base());
    expect(out).toContain(TODAY);
    expect(out).toContain(D3);
    expect(out).toHaveLength(7); // 7-day window ending today, requested 2 included
  });

  it("fully-synced store keeps only today (it keeps growing during the day)", () => {
    const out = planDatesForStore(
      base({
        existingSnap: new Set([TODAY, YESTERDAY]),
        existingShifts: new Set([TODAY, YESTERDAY]),
        existingSales: new Set([TODAY, YESTERDAY]),
        existingReceipts: new Set([TODAY, YESTERDAY]),
      }),
    );
    expect(out).toEqual([TODAY]);
  });

  it("skips dates whose artifacts are all present, keeps incomplete ones", () => {
    const out = planDatesForStore(
      base({
        existingSnap: new Set([TODAY, YESTERDAY]),
        existingShifts: new Set([TODAY]), // yesterday missing shifts → re-sync
        existingSales: new Set([TODAY, YESTERDAY]),
        existingReceipts: new Set([TODAY, YESTERDAY]),
      }),
    );
    expect(out).toEqual([TODAY, YESTERDAY]);
  });

  it("filters within a wider requested window without expanding it", () => {
    const out = planDatesForStore(
      base({
        requestedDates: [TODAY, YESTERDAY, D2, D3],
        existingSnap: new Set([TODAY, YESTERDAY, D2, D3]),
        existingShifts: new Set([TODAY, YESTERDAY, D2, D3]),
        existingSales: new Set([TODAY, YESTERDAY, D2, D3]),
        existingReceipts: new Set([TODAY, D2]), // yesterday + D3 missing receipts
      }),
    );
    expect(out).toEqual([TODAY, YESTERDAY, D3]);
  });

  it("falls back to today when every requested date is complete", () => {
    const out = planDatesForStore(
      base({
        requestedDates: [YESTERDAY],
        existingSnap: new Set([YESTERDAY]),
        existingShifts: new Set([YESTERDAY]),
        existingSales: new Set([YESTERDAY]),
        existingReceipts: new Set([YESTERDAY]),
      }),
    );
    expect(out).toEqual([TODAY]);
  });
});

describe("taskKey", () => {
  it("is stable per (account, store, date)", () => {
    expect(taskKey("acc", "store", "2026-12-19")).toBe("acc|store|2026-12-19");
    expect(taskKey("acc", "store", "2026-12-19")).toBe(taskKey("acc", "store", "2026-12-19"));
    expect(taskKey("acc", "store2", "2026-12-19")).not.toBe(taskKey("acc", "store", "2026-12-19"));
  });
});
