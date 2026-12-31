import { LEGACY_PAYMENT_TYPE_BUCKETS, resolvePaymentBucket } from "@/modules/loyverse-sandbox/mapping-config";
import { detectDayShiftAnomalies } from "./shift-anomalies";

// ── Accounting copy-row config — same order as the "Accounting Master 2027" sheet ──
// Shared lib powering the "copy" line in Shift & Sales (ShiftsPreview) and the
// multi-day "Copy" tab of Loyverse Export, with the exact same single-line format.
// Computed sheet columns (totals/variances) keep their tab position so a paste
// lands on the right cells; their values stay empty (sheet formulas compute them).

export const TEMPLATE_COLUMNS = [
  "date",
  "sales_drinks_ttc",
  "sales_ticket_ttc",
  "sales_snack_ttc",
  "sales_merchandise_ttc",
  "sales_card_surcharge",
  "sales_net_inc_vat",   // Total Sales (incl. VAT)
  "vat_amount",
  "sales_net_excl_vat",  // Total Sales (excl. VAT)
  "payment_cash",
  "payment_qr",
  "payment_credit_card",
  "payments_total",      // Total Payments
  "payment_delta",       // Payment Variance
  "exp_staff_meals_cash",
  "exp_fnb_cash",
  "exp_merchandise_cash",
  "exp_animal_care_cash",
  "exp_supplies_maintenance_cash",
  "exp_other_cash",
  "exp_pos_total",       // Total POS Expenses
  "exp_cash_total",      // Cash Expenses (Safe)
  "exp_bank_expenses",
  "exp_total",           // Total Expenses
  "hr_salary_cash",
  "hr_salary_bank",
  "hr_challenge_cash",
  "hr_challenge_bank",
  "hr_service_charge_cash",
  "hr_service_charge_bank",
  "hr_advance_cash",
  "hr_advance_bank",
  "hr_cash_total",       // Total HR Cash
  "hr_bank_total",       // Total HR Bank
  "hr_total",            // Total HR Payments
  "cash_end_day",
  "cash_deposits",
  "cash_safe",           // Safe Balance
  "actual_safe_balance",
  "safe_variance",
  "safe_adjustment",
] as const;

export type TemplateColumn = (typeof TEMPLATE_COLUMNS)[number];

export const COMPUTED_COLS = new Set<string>([
  "sales_net_inc_vat",
  "sales_net_excl_vat",
  "payments_total",
  "payment_delta",
  "exp_pos_total",
  "exp_cash_total",
  "exp_total",
  "hr_cash_total",
  "hr_bank_total",
  "hr_total",
  "cash_end_day",
  "cash_safe",
  "safe_variance",
]);

// Visible columns in accounting copy table — stop at CC, no date, no scroll on desktop
export const VISIBLE_COLUMNS = TEMPLATE_COLUMNS.filter(
  (c) => c !== "date" && TEMPLATE_COLUMNS.indexOf(c) <= TEMPLATE_COLUMNS.indexOf("payment_credit_card"),
) as unknown as typeof TEMPLATE_COLUMNS;

export const COLUMN_LABELS: Record<string, string> = {
  date: "date",
  sales_drinks_ttc: "Drinks",
  sales_ticket_ttc: "Tickets",
  sales_snack_ttc: "Snacks",
  sales_merchandise_ttc: "Merchandise",
  sales_card_surcharge: "Card Surcharge",
  sales_net_inc_vat: "Sales incl. VAT",
  vat_amount: "VAT Amount",
  sales_net_excl_vat: "Sales excl. VAT",
  payment_cash: "Cash",
  payment_qr: "QR Payment",
  payment_credit_card: "Credit Card",
  payments_total: "Total Payments",
  payment_delta: "Payment Variance",
  exp_staff_meals_cash: "Staff Meals",
  exp_fnb_cash: "Food & Beverage",
  exp_merchandise_cash: "Merchandise Purchase",
  exp_animal_care_cash: "Animal Care",
  exp_supplies_maintenance_cash: "Supplies & Maintenance",
  exp_other_cash: "Other Expenses",
  exp_pos_total: "Total POS Expenses",
  exp_cash_total: "Cash Expenses (Safe)",
  exp_bank_expenses: "Bank Expenses",
  exp_total: "Total Expenses",
  hr_salary_cash: "Salaries (Cash)",
  hr_salary_bank: "Salaries (Bank)",
  hr_challenge_cash: "Challenge Rewards (Cash)",
  hr_challenge_bank: "Challenge Rewards (Bank)",
  hr_service_charge_cash: "Service Charge (Cash)",
  hr_service_charge_bank: "Service Charge (Bank)",
  hr_advance_cash: "Salary Advances (Cash)",
  hr_advance_bank: "Salary Advances (Bank)",
  hr_cash_total: "Total HR Cash",
  hr_bank_total: "Total HR Bank",
  hr_total: "Total HR Payments",
  cash_end_day: "Cash End of Day",
  cash_deposits: "Cash Deposits",
  cash_safe: "Safe Balance",
  actual_safe_balance: "Actual Safe Balance",
  safe_variance: "Safe Variance",
  safe_adjustment: "Safe Adjustment",
};

export interface SnapshotLike {
  sales_drinks_ttc: number | string | null;
  sales_ticket_ttc: number | string | null;
  sales_snack_ttc: number | string | null;
  sales_merchandise_ttc: number | string | null;
  sales_card_surcharge: number | string | null;
  vat_amount: number | string | null;
  payment_cash: number | string | null;
  payment_qr: number | string | null;
  payment_credit_card: number | string | null;
}

export function n(v: unknown): number {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const p = parseFloat(v.replace(/,/g, ""));
    return Number.isFinite(p) ? p : 0;
  }
  return 0;
}

export function formatCopyNumber(v: number): string {
  // raw number, no thousands sep, dot decimal — matches parseNumeric() in import-sheets/lib.ts
  if (!Number.isFinite(v) || v === 0) return v === 0 ? "0" : "";
  const s = String(v);
  return s;
}

export function buildAccountingValues(
  shift: Record<string, unknown> | null,
  snapshot: SnapshotLike | null,
  date: string,
  paymentMap: Map<string, string>,
): Record<string, string> {
  return buildAccountingValuesFromShifts(
    shift ? [shift] : [],
    snapshot,
    date,
    paymentMap,
  ).values;
}

/**
 * Multi-shift version — aggregates ALL shifts of the day (fixes the old
 * `shifts[0]`-only behaviour) and falls back to the receipt-based snapshot
 * for payments/VAT/surcharge when a shift is incoherent (spans midnight,
 * excessive duration — e.g. closed then immediately reopened for the next
 * day). Shift data of an overnight shift mixes two calendar days, while the
 * snapshot is day-correct.
 */
export function buildAccountingValuesFromShifts(
  shifts: Record<string, unknown>[],
  snapshot: SnapshotLike | null,
  date: string,
  paymentMap: Map<string, string>,
): { values: Record<string, string>; warning: string | null; paymentsFromSnapshot: boolean } {
  const out: Record<string, string> = {};
  for (const c of TEMPLATE_COLUMNS) out[c] = "";
  out["date"] = date;

  if (shifts.length === 0 && !snapshot) return { values: out, warning: null, paymentsFromSnapshot: false };

  const anomaly = detectDayShiftAnomalies(shifts, date);
  const useShiftFigures = shifts.length > 0 && !anomaly.hasAnomaly;

  // Sales — prefer snapshot (correct bucket mapping), fallback 0
  if (snapshot) {
    out["sales_drinks_ttc"] = formatCopyNumber(n(snapshot.sales_drinks_ttc));
    out["sales_ticket_ttc"] = formatCopyNumber(n(snapshot.sales_ticket_ttc));
    out["sales_snack_ttc"] = formatCopyNumber(n(snapshot.sales_snack_ttc));
    out["sales_merchandise_ttc"] = formatCopyNumber(n(snapshot.sales_merchandise_ttc));
    // surcharge: prefer aggregated shift surcharge, fallback snapshot
    const shiftSurcharge = useShiftFigures
      ? shifts.reduce((acc, s) => acc + n((s as Record<string, unknown>)["surcharge"]), 0)
      : 0;
    const val = shiftSurcharge !== 0 ? shiftSurcharge : n(snapshot.sales_card_surcharge);
    out["sales_card_surcharge"] = formatCopyNumber(val);
  } else if (useShiftFigures) {
    // No snapshot — try shift surcharge as fallback? Leave sales_* empty since shift has no breakdown
    const s = shifts.reduce((acc, sh) => acc + n((sh as Record<string, unknown>)["surcharge"]), 0);
    if (s) out["sales_card_surcharge"] = formatCopyNumber(s);
  }

  // VAT — sum of shift.taxes[].money_amount across all shifts, fallback snapshot vat_amount
  if (useShiftFigures && shifts.some((s) => Array.isArray(s["taxes"]))) {
    let sum = 0;
    let count = 0;
    for (const s of shifts) {
      if (!Array.isArray(s["taxes"])) continue;
      count += (s["taxes"] as unknown[]).length;
      sum += (s["taxes"] as Record<string, unknown>[]).reduce(
        (acc, t) => acc + n(t["money_amount"] ?? t["amount"] ?? t["tax_amount"]),
        0,
      );
    }
    if (sum !== 0 || count > 0) out["vat_amount"] = formatCopyNumber(sum);
    else if (snapshot) out["vat_amount"] = formatCopyNumber(n(snapshot.vat_amount));
  } else if (snapshot) {
    out["vat_amount"] = formatCopyNumber(n(snapshot.vat_amount));
  }

  // Payments — from aggregated shift.payments bucketed, fallback snapshot
  const shiftPaymentsCount = useShiftFigures
    ? shifts.reduce((acc, s) => acc + (Array.isArray(s["payments"]) ? (s["payments"] as unknown[]).length : 0), 0)
    : 0;
  let paymentsFromSnapshot = !useShiftFigures && shifts.length > 0 && snapshot !== null;
  if (useShiftFigures && shiftPaymentsCount > 0) {
    const buckets: Record<string, number> = { cash: 0, scan: 0, credit_card: 0 };
    let unresolved = 0;
    for (const s of shifts) {
      if (!Array.isArray(s["payments"])) continue;
      for (const p of s["payments"] as Record<string, unknown>[]) {
        const pid = String(p["payment_type_id"] ?? "");
        const name = paymentMap.get(pid);
        const type = p["type"] as string | undefined;
        const legacy = LEGACY_PAYMENT_TYPE_BUCKETS[pid];
        if (!legacy && name === undefined) unresolved++;
        const bucket = legacy ?? resolvePaymentBucket(type ?? null, name ?? null);
        const amt = n(p["money_amount"]);
        if (bucket === "cash") buckets.cash += amt;
        else if (bucket === "scan") buckets.scan += amt;
        else if (bucket === "credit_card") buckets.credit_card += amt;
      }
    }
    if (unresolved > 0 && snapshot) {
      // A POS swap recreates payment types with new ids; unknown ids can't be
      // bucketed from the shift alone. The receipt-based snapshot carries the
      // complete, day-correct buckets — use it wholesale.
      out["payment_cash"] = formatCopyNumber(n(snapshot.payment_cash));
      out["payment_qr"] = formatCopyNumber(n(snapshot.payment_qr));
      out["payment_credit_card"] = formatCopyNumber(n(snapshot.payment_credit_card));
      paymentsFromSnapshot = true;
    } else {
      out["payment_cash"] = formatCopyNumber(buckets.cash);
      out["payment_qr"] = formatCopyNumber(buckets.scan);
      out["payment_credit_card"] = formatCopyNumber(buckets.credit_card);
    }
  } else if (snapshot) {
    out["payment_cash"] = formatCopyNumber(n(snapshot.payment_cash));
    out["payment_qr"] = formatCopyNumber(n(snapshot.payment_qr));
    out["payment_credit_card"] = formatCopyNumber(n(snapshot.payment_credit_card));
  }

  // computed + manual expense/HR/treasury stay "" (sheet formulas / manual input)
  COMPUTED_COLS.forEach((c) => {
    out[c] = "";
  });
  return {
    values: out,
    warning: anomaly.warning,
    paymentsFromSnapshot,
  };
}

/** Single-day copy line — same format as Shift & Sales "copy" button. */
export function buildCopyLine(values: Record<string, string>): string {
  return (VISIBLE_COLUMNS as unknown as string[]).map((c) => values[c] ?? "").join("\t");
}

/** Multi-day copy text — one line per day, joined with \n, ready for Excel paste. */
export function buildCopyText(lines: string[]): string {
  return lines.join("\n");
}

export function formatDateDDMMYYYY(dateStr: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!m) return dateStr;
  return `${m[3]} ${m[2]} ${m[1]}`;
}

/** Display-only thousands separator ("1000000" → "1,000,000").
 *  The clipboard copy path keeps the raw value (see formatCopyNumber). */
export function formatDisplayNumber(raw: string): string {
  if (raw === "") return "";
  const parsed = parseFloat(raw.replace(/,/g, ""));
  if (!Number.isFinite(parsed)) return raw;
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(parsed);
}

/** Display-only amount with thousands separator (0 → "0", non-finite → "—"). */
export function formatDisplayAmount(value: number): string {
  if (!Number.isFinite(value)) return "—";
  if (value === 0) return "0";
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(value);
}
