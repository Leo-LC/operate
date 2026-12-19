/**
 * Pure planning helpers for the Loyverse sync — no DB, no network, testable.
 *
 * The sync works on a task list of (account, store, date) units. Each unit is
 * idempotent (all upserts target stable conflict keys), so a run can be
 * interrupted at any point and resumed: done units are skipped via the run's
 * done_keys, and the existence checks below skip dates that are already fully
 * synced in the data tables.
 */

export type SyncTaskKey = string; // `${account_key}|${store_id}|${date}`

export function taskKey(accountKey: string, storeId: string, date: string): SyncTaskKey {
  return `${accountKey}|${storeId}|${date}`;
}

export type PlanDatesArgs = {
  requestedDates: string[];
  bangkokToday: string;
  force: boolean;
  /** triggeredBy === "manual" && dates.length <= 5 — explicit small request, no expansion. */
  manualExplicit: boolean;
  existingSnap: Set<string>;
  existingShifts: Set<string>;
  existingSales: Set<string>;
  existingReceipts: Set<string>;
};

/**
 * Dates this store must (re)sync for the requested window.
 *
 * - force → everything requested.
 * - Store looks stale (no shifts/sales, or no snapshot at all) for a routine
 *   J/J-1 window → catch up the last 7 days. Stores are synced at least daily
 *   in the normal flow, so a 30-day expansion only made routine runs take
 *   minutes; longer gaps go through the DB-driven backfill or a retro run.
 * - Otherwise → only dates that are incomplete (missing any of the four
 *   artifacts); today is always refreshed (it keeps growing during the day).
 */
export function planDatesForStore(args: PlanDatesArgs): string[] {
  const { requestedDates: dates, bangkokToday, force, manualExplicit } = args;
  if (force || manualExplicit) return dates;

  const existingSnapSet = args.existingSnap;
  const existingShiftSet = args.existingShifts;
  const existingSalesSet = args.existingSales;
  const existingReceiptSet = args.existingReceipts;

  if ((existingShiftSet.size === 0 || existingSalesSet.size === 0) && dates.length <= 2) {
    return expandToLast7(dates, bangkokToday);
  }
  if (existingSnapSet.size === 0 && dates.length <= 2) {
    return expandToLast7(dates, bangkokToday);
  }
  const filtered = dates.filter((d) => {
    if (d === bangkokToday) return true;
    return !existingSnapSet.has(d) || !existingShiftSet.has(d) || !existingSalesSet.has(d) || !existingReceiptSet.has(d);
  });
  return filtered.length > 0 ? filtered : [bangkokToday];
}

function expandToLast7(dates: string[], bangkokToday: string): string[] {
  // Same window as getBangkokDates(7): [today, …, today-6], with the requested
  // dates always kept. Inlined so this module stays dependency-free.
  const out: string[] = [...dates];
  const start = new Date(`${bangkokToday}T12:00:00Z`);
  for (let i = 0; i <= 6; i++) {
    const d = new Date(start);
    d.setUTCDate(d.getUTCDate() - i);
    const iso = d.toISOString().slice(0, 10);
    if (!out.includes(iso)) out.push(iso);
  }
  return out;
}
