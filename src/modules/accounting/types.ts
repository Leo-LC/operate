export interface DailyEntry {
  id: string;
  organization_id: string;
  location_id: string;
  entry_date: string;

  sales_drinks_ttc: number;
  sales_ticket_ttc: number;
  sales_snack_ttc: number;
  sales_merchandise_ttc: number;
  sales_card_surcharge: number;

  // manually entered by staff — sales amounts already include VAT
  vat_amount: number;

  payment_cash: number;
  payment_qr: number;
  payment_credit_card: number;

  exp_staff_meals_cash: number;
  exp_fnb_cash: number;
  exp_merchandise_cash: number;
  exp_animal_care_cash: number;
  exp_supplies_maintenance_cash: number;
  exp_other_cash: number;
  exp_bank_expenses: number;
  // Legacy 2026 columns — still in the DB for history, hidden from the 2027 UI.
  // Edits preserve their stored values (they are omitted from form payloads).
  exp_boss_fees_cash: number;
  exp_makro_bank: number;
  exp_other_bank: number;

  hr_salary_cash: number;
  hr_salary_bank: number;
  hr_challenge_cash: number;
  hr_challenge_bank: number;
  hr_service_charge_cash: number;
  hr_service_charge_bank: number;
  hr_advance_cash: number;
  hr_advance_bank: number;

  cash_end_day: number;
  cash_deposits: number;
  cash_safe: number;
  cash_safe_is_override: boolean;
  actual_safe_balance: number;
  safe_adjustment: number;

  notes: string | null;
  created_at: string;
  updated_at: string;
}

export type EntryNumericKey = keyof Omit<DailyEntry, "id" | "organization_id" | "location_id" | "entry_date" | "notes" | "cash_safe_is_override" | "created_at" | "updated_at">;

export const EMPTY_ENTRY: Omit<DailyEntry, "id" | "organization_id" | "location_id" | "entry_date" | "created_at" | "updated_at"> = {
  sales_drinks_ttc: 0, sales_ticket_ttc: 0, sales_snack_ttc: 0, sales_merchandise_ttc: 0, sales_card_surcharge: 0,
  vat_amount: 0,
  payment_cash: 0, payment_qr: 0, payment_credit_card: 0,
  exp_staff_meals_cash: 0, exp_fnb_cash: 0, exp_merchandise_cash: 0, exp_animal_care_cash: 0, exp_supplies_maintenance_cash: 0, exp_other_cash: 0,
  exp_bank_expenses: 0,
  exp_boss_fees_cash: 0, exp_makro_bank: 0, exp_other_bank: 0,
  hr_salary_cash: 0, hr_salary_bank: 0, hr_challenge_cash: 0, hr_challenge_bank: 0, hr_service_charge_cash: 0, hr_service_charge_bank: 0, hr_advance_cash: 0, hr_advance_bank: 0,
  cash_end_day: 0, cash_deposits: 0, cash_safe: 0, cash_safe_is_override: false,
  actual_safe_balance: 0, safe_adjustment: 0,
  notes: null,
};

/** Sum of sales lines entered by staff. Amounts are VAT-inclusive as entered. */
export function salesNetTotal(e: DailyEntry): number {
  return e.sales_drinks_ttc + e.sales_ticket_ttc + e.sales_snack_ttc + e.sales_merchandise_ttc + e.sales_card_surcharge;
}

export function expCashTotal(e: DailyEntry): number {
  return e.exp_staff_meals_cash + e.exp_fnb_cash + e.exp_merchandise_cash + e.exp_animal_care_cash + e.exp_supplies_maintenance_cash + e.exp_boss_fees_cash + e.exp_other_cash;
}

export function expBankTotal(e: DailyEntry): number {
  return e.exp_bank_expenses;
}

export function expTotal(e: DailyEntry): number {
  return expCashTotal(e) + expBankTotal(e);
}

export function hrTotal(e: DailyEntry): number {
  return e.hr_salary_cash + e.hr_salary_bank + e.hr_challenge_cash + e.hr_challenge_bank + e.hr_service_charge_cash + e.hr_service_charge_bank + e.hr_advance_cash + e.hr_advance_bank;
}

/** Sales amounts are VAT-inclusive, so delta = sales − payments (matches the sheet's payment_delta) */
export function paymentDelta(e: DailyEntry): number {
  return salesNetTotal(e) - (e.payment_cash + e.payment_qr + e.payment_credit_card);
}

/** cash received - cash expenses = cash remaining at end of day */
export function cashEndDayCalc(e: DailyEntry): number {
  return e.payment_cash - expCashTotal(e);
}

/** HR paid out of cash — bank payments never touch the cash safe */
export function hrCashPaid(e: DailyEntry): number {
  return e.hr_salary_cash + e.hr_challenge_cash + e.hr_service_charge_cash + e.hr_advance_cash;
}

/**
 * prev day's safe + today's end-of-day cash - cash physically leaving - cash HR paid.
 * Matches the sheet's cash_safe formula: prev + cash_end_day - cash_deposits - hrCashPaid
 */
export function cashSafeCalc(cashEndDay: number, prevCashSafe: number, cashDeposits: number, hrCash: number): number {
  return prevCashSafe + cashEndDay - cashDeposits - hrCash;
}

/**
 * Columns of daily_entries needed to compute sales/expenses/HR summaries
 * server-side. Narrowing the select (instead of "*") cuts rows pulled by
 * reports — notably the TEXT notes and metadata columns that aren't summed.
 */
export const DAILY_ENTRY_SUMMARY_COLUMNS = [
  "sales_drinks_ttc", "sales_ticket_ttc", "sales_snack_ttc", "sales_merchandise_ttc", "sales_card_surcharge",
  "exp_staff_meals_cash", "exp_fnb_cash", "exp_merchandise_cash", "exp_animal_care_cash", "exp_supplies_maintenance_cash", "exp_other_cash",
  "exp_bank_expenses",
  "hr_salary_cash", "hr_salary_bank", "hr_challenge_cash", "hr_challenge_bank", "hr_service_charge_cash", "hr_service_charge_bank", "hr_advance_cash", "hr_advance_bank",
] as const;

// ── Monthly fixed expenses ────────────────────────────────────────────────────

export interface MonthlyFixedExpense {
  id: string;
  organization_id: string;
  location_id: string;
  year: number;
  month: number; // 1–12
  category_values: Record<string, number>;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export function fixedExpenseTotal(e: MonthlyFixedExpense): number {
  return Object.values(e.category_values).reduce((s, v) => s + (v ?? 0), 0);
}

export interface FixedExpenseCategory {
  id: string;
  organization_id: string;
  key: string;
  label: string;
  sort_order: number;
  is_active: boolean;
  created_at: string;
}

// ── Legacy (kept for backward compat with existing API route) ────────────────

export interface MonthlyFixedCost {
  id: string;
  location_id: string;
  month: string;
  amount: number;
  notes: string | null;
}

// ── Form helpers ─────────────────────────────────────────────────────────────

export type EntryFormState = {
  [K in keyof typeof EMPTY_ENTRY]: K extends "notes" ? string : K extends "cash_safe_is_override" ? boolean : string;
};

/** Only includes keys from EMPTY_ENTRY — prevents metadata fields (entry_date, id, etc.)
 *  from leaking into form state and corrupting saves. */
export function toFormState(entry: Partial<DailyEntry>): EntryFormState {
  const result: Record<string, unknown> = {};
  for (const key of Object.keys(EMPTY_ENTRY)) {
    const val = (entry as Record<string, unknown>)[key] ?? (EMPTY_ENTRY as Record<string, unknown>)[key];
    if (key === "notes") {
      result[key] = val === null || val === undefined ? "" : String(val);
    } else if (key === "cash_safe_is_override") {
      result[key] = Boolean(val);
    } else {
      result[key] = val === null || val === undefined ? "" : String(val);
    }
  }
  return result as EntryFormState;
}

export function fromFormState(form: EntryFormState): Omit<DailyEntry, "id" | "organization_id" | "location_id" | "entry_date" | "created_at" | "updated_at"> {
  const result: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(form)) {
    if (k === "notes") {
      result[k] = (v as string).trim() || null;
    } else if (k === "cash_safe_is_override") {
      result[k] = Boolean(v);
    } else {
      result[k] = parseFloat(v as string) || 0;
    }
  }
  return result as ReturnType<typeof fromFormState>;
}
