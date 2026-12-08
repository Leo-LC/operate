/**
 * Tickets-vs-payments reconciliation (pure).
 *
 * Sums every ticket payment by payment type — mirroring the sync's sign rules
 * (cancelled receipts excluded, refunds negated — see aggregateReceipts'
 * signedMultiplier) — then diffs it against the shift report's payment lines.
 * A non-zero diff is exactly the "il manque quelques balles sur la carte
 * bleue" investigation.
 */

import type { PaymentLine } from "./shift-summary";

/**
 * Slim ticket header as read from the `loyverse_receipts` table (written by
 * the sync via `receipts-store.ts`). `type` carries the sign semantics:
 * cancelled receipts are excluded from totals, refunds count negative.
 */
export type TicketRow = {
  account_key: string;
  store_id: string;
  location_id: string | null;
  date: string;
  receipt_number: string;
  /** HH:mm in Bangkok time. */
  time: string;
  type: "SALE" | "REFUND" | "CANCELLED";
  /** Absolute receipt total (THB). */
  total: number;
  payments: { payment_type_id?: string; name?: string; type?: string; money_amount?: number }[];
};

export type ReconciliationRow = {
  id: string;
  label: string;
  /** Σ ticket payments for this type (signed: refunds negative). */
  ticketsTotal: number;
  /** Shift report total for this type. */
  shiftTotal: number;
  /** ticketsTotal − shiftTotal. */
  diff: number;
};

/** Σ payments per payment_type_id across tickets (cancelled excluded, refunds negated). */
export function sumTicketPayments(tickets: TicketRow[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const t of tickets) {
    if (t.type === "CANCELLED") continue;
    const mult = t.type === "REFUND" ? -1 : 1;
    for (const p of t.payments) {
      const id = p.payment_type_id ?? p.name ?? "?";
      m.set(id, (m.get(id) ?? 0) + (p.money_amount ?? 0) * mult);
    }
  }
  return m;
}

/**
 * One row per payment type present on either side. Sorted by |diff| desc —
 * the gap you are hunting is the first line you see.
 */
export function reconcilePayments(
  tickets: TicketRow[],
  shiftPayments: PaymentLine[],
  paymentMap: Map<string, string>,
): ReconciliationRow[] {
  const ticketTotals = sumTicketPayments(tickets);
  const ids = new Set<string>(
    Array.from(ticketTotals.keys()).concat(shiftPayments.map((p) => p.id)),
  );
  const rows: ReconciliationRow[] = [];
  Array.from(ids).forEach((id) => {
    const shiftLine = shiftPayments.find((p) => p.id === id);
    const ticketsTotal = round2(ticketTotals.get(id) ?? 0);
    const shiftTotal = round2(shiftLine?.amount ?? 0);
    rows.push({
      id,
      label: paymentMap.get(id) ?? shiftLine?.label ?? id,
      ticketsTotal,
      shiftTotal,
      diff: round2(ticketsTotal - shiftTotal),
    });
  });
  rows.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff) || b.shiftTotal - a.shiftTotal);
  return rows;
}

/** 2-decimal rounding — THB amounts; kills float noise like 0.10000000000000009. */
function round2(v: number): number {
  return Math.round(v * 100) / 100;
}
