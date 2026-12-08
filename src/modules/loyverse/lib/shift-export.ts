/**
 * CSV exports for the Shifts tab (client-side Blob download, UTF-8 BOM so
 * Excel opens Thai/accents correctly — same convention as the server routes).
 *
 * Pure builders: `downloadCsv` is the only browser-bound function, kept
 * separate so the builders stay unit-testable.
 */

import type { TicketRow } from "./ticket-reconciliation";
import type { ReconciliationRow } from "./ticket-reconciliation";
import type { SalesSummary, PaymentLine, CashControl, CashMovementLine } from "./shift-summary";

export function csvCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: unknown[][]): string {
  return rows.map((r) => r.map(csvCell).join(",")).join("\n");
}

/** Browser download: BOM + Blob + anchor click (EmployeesListClient pattern). */
export function downloadCsv(filename: string, content: string): void {
  const blob = new Blob(["\ufeff" + content], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function paymentLabel(p: TicketRow["payments"][number], paymentMap: Map<string, string>): string {
  const id = p.payment_type_id ?? "";
  return paymentMap.get(id) ?? p.name ?? id ?? "";
}

/**
 * One row per ticket payment (a multi-payment ticket gets one row per
 * payment) so the sheet pivots cleanly by payment type. With a payment
 * filter, only that type's rows are kept.
 */
export function buildTicketsCsv(
  tickets: TicketRow[],
  opts: { date: string; shop: string; paymentFilterId?: string | null; paymentMap: Map<string, string> },
): string {
  const rows: unknown[][] = [["date", "time", "receipt_number", "type", "ticket_total", "payment_type", "payment_amount"]];
  for (const t of tickets) {
    const payments = t.payments.length > 0 ? t.payments : [null];
    for (const p of payments) {
      const pid = p?.payment_type_id ?? p?.name ?? "";
      if (opts.paymentFilterId && pid !== opts.paymentFilterId) continue;
      rows.push([
        opts.date,
        t.time,
        t.receipt_number,
        t.type,
        t.total.toFixed(2),
        p ? paymentLabel(p, opts.paymentMap) : "",
        p ? (p.money_amount ?? 0).toFixed(2) : "",
      ]);
    }
  }
  return toCsv(rows);
}

/** payment_type, tickets total, shift total, diff — the gap-hunting sheet. */
export function buildReconciliationCsv(rows: ReconciliationRow[]): string {
  const out: unknown[][] = [["payment_type", "tickets_total", "shift_total", "diff_tickets_minus_shift"]];
  for (const r of rows) {
    out.push([r.label, r.ticketsTotal.toFixed(2), r.shiftTotal.toFixed(2), r.diff.toFixed(2)]);
  }
  return toCsv(out);
}

/** section,line,value_thb — sales / payments / cash control / movements. */
export function buildShiftSummaryCsv(input: {
  date: string;
  shop: string;
  sales: SalesSummary;
  payments: PaymentLine[];
  cash: CashControl;
  movements: CashMovementLine[];
}): string {
  const rows: unknown[][] = [["section", "line", "value_thb"]];
  const push = (section: string, line: string, value: number | string | null | undefined) => {
    if (value === null || value === undefined) return;
    rows.push([section, line, typeof value === "number" ? value.toFixed(2) : value]);
  };

  push("meta", "date", input.date);
  rows.push(["meta", "shop", input.shop]);

  push("sales", "Gross sales", input.sales.gross_sales);
  push("sales", "Discounts", input.sales.discounts);
  push("sales", "Refunds", input.sales.refunds);
  push("sales", "Net sales", input.sales.net_sales);
  push("sales", "Taxes", input.sales.taxes);
  push("sales", "Surcharge", input.sales.surcharge);

  for (const p of input.payments) push("payments", p.label, p.amount);
  push("payments", "Total collected", input.payments.reduce((a, l) => a + l.amount, 0));

  push("cash control", "Starting cash", input.cash.starting_cash);
  push("cash control", "Cash payments", input.cash.cash_payments);
  push("cash control", "Paid in", input.cash.paid_in);
  push("cash control", "Paid out", input.cash.paid_out);
  push("cash control", "Cash refunds", input.cash.cash_refunds);
  push("cash control", "Expected cash", input.cash.expected_cash);
  push("cash control", "Actual cash", input.cash.actual_cash);
  push("cash control", "Cash difference", input.cash.difference);

  for (const m of input.movements) {
    rows.push(["cash movements", `${m.label} — ${m.reason}`, m.amount.toFixed(2)]);
  }

  return toCsv(rows);
}

export function shiftFilename(date: string, shop: string, kind: string): string {
  const shopSlug = shop.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `${kind}-${date}${shopSlug ? `-${shopSlug}` : ""}.csv`;
}
