/**
 * Sheet layouts the accounting import understands, mapped onto the canonical
 * daily_entries columns (2027 naming, matching the "Accounting Master 2027"
 * sheet labels).
 *
 * - LAYOUT_2027: "Accounting Master 2027" sheets — human labels, computed
 *   total/variance columns ignored on import.
 * - LAYOUT_2026: legacy 2026 sheets — snake_case headers. Kept so old sheets
 *   stay importable (retro fixes) while shops migrate to 2027 documents.
 */

export const ENTRY_FIELDS = [
  "sales_drinks_ttc",
  "sales_ticket_ttc",
  "sales_snack_ttc",
  "sales_merchandise_ttc",
  "sales_card_surcharge",
  "vat_amount",
  "payment_cash",
  "payment_qr",
  "payment_credit_card",
  "exp_staff_meals_cash",
  "exp_fnb_cash",
  "exp_merchandise_cash",
  "exp_animal_care_cash",
  "exp_supplies_maintenance_cash",
  "exp_other_cash",
  "exp_bank_expenses",
  "hr_salary_cash",
  "hr_salary_bank",
  "hr_challenge_cash",
  "hr_challenge_bank",
  "hr_service_charge_cash",
  "hr_service_charge_bank",
  "hr_advance_cash",
  "hr_advance_bank",
  "cash_end_day",
  "cash_deposits",
  "cash_safe",
  "actual_safe_balance",
  "safe_adjustment",
] as const;

export type EntryField = (typeof ENTRY_FIELDS)[number];

/** Legacy 2026-only DB columns — kept for history, no longer written by 2027 sheets. */
export type LegacyEntryField = "exp_boss_fees_cash" | "exp_makro_bank" | "exp_other_bank";

export type SheetField = EntryField | LegacyEntryField;

export interface SheetLayout {
  id: "2027" | "2026";
  /** sheet header label → db column */
  columns: Array<{ sheet: string; db: SheetField }>;
}

export const LAYOUT_2027: SheetLayout = {
  id: "2027",
  columns: [
    { sheet: "Drinks",                      db: "sales_drinks_ttc" },
    { sheet: "Tickets",                     db: "sales_ticket_ttc" },
    { sheet: "Snacks",                      db: "sales_snack_ttc" },
    { sheet: "Merchandise",                 db: "sales_merchandise_ttc" },
    { sheet: "Card Surcharge",              db: "sales_card_surcharge" },
    { sheet: "VAT Amount",                  db: "vat_amount" },
    { sheet: "Cash",                        db: "payment_cash" },
    { sheet: "QR Payment",                  db: "payment_qr" },
    { sheet: "Credit Card",                 db: "payment_credit_card" },
    { sheet: "Staff Meals",                 db: "exp_staff_meals_cash" },
    { sheet: "Food & Beverage",             db: "exp_fnb_cash" },
    { sheet: "Merchandise Purchase",        db: "exp_merchandise_cash" },
    { sheet: "Animal Care",                 db: "exp_animal_care_cash" },
    { sheet: "Supplies & Maintenance",      db: "exp_supplies_maintenance_cash" },
    { sheet: "Other Expenses",              db: "exp_other_cash" },
    { sheet: "Bank Expenses",               db: "exp_bank_expenses" },
    { sheet: "Salaries (Cash)",             db: "hr_salary_cash" },
    { sheet: "Salaries (Bank)",             db: "hr_salary_bank" },
    { sheet: "Challenge Rewards (Cash)",    db: "hr_challenge_cash" },
    { sheet: "Challenge Rewards (Bank)",    db: "hr_challenge_bank" },
    { sheet: "Service Charge (Cash)",       db: "hr_service_charge_cash" },
    { sheet: "Service Charge (Bank)",       db: "hr_service_charge_bank" },
    { sheet: "Salary Advances (Cash)",      db: "hr_advance_cash" },
    { sheet: "Salary Advances (Bank)",      db: "hr_advance_bank" },
    { sheet: "Cash End of Day",             db: "cash_end_day" },
    { sheet: "Cash Deposits",               db: "cash_deposits" },
    { sheet: "Safe Balance",                db: "cash_safe" },
    { sheet: "Actual Safe Balance",         db: "actual_safe_balance" },
    { sheet: "Safe Adjustment",             db: "safe_adjustment" },
  ],
};

export const LAYOUT_2026: SheetLayout = {
  id: "2026",
  columns: [
    { sheet: "sales_drinks_net",   db: "sales_drinks_ttc" },
    { sheet: "sales_ticket_net",   db: "sales_ticket_ttc" },
    { sheet: "sales_snack_net",    db: "sales_snack_ttc" },
    { sheet: "sales_goodies_net",  db: "sales_merchandise_ttc" },
    { sheet: "sales_card_surcharge", db: "sales_card_surcharge" },
    { sheet: "vat_7",              db: "vat_amount" },
    { sheet: "payment_cash",       db: "payment_cash" },
    { sheet: "payment_scan",       db: "payment_qr" },
    { sheet: "payment_credit_card", db: "payment_credit_card" },
    { sheet: "exp_staff_food_cash", db: "exp_staff_meals_cash" },
    { sheet: "exp_drinks_cash",    db: "exp_fnb_cash" },
    { sheet: "exp_goodies_cash",   db: "exp_merchandise_cash" },
    { sheet: "exp_animals_cash",   db: "exp_animal_care_cash" },
    { sheet: "exp_supply_cash",    db: "exp_supplies_maintenance_cash" },
    { sheet: "exp_boss_fees_cash", db: "exp_boss_fees_cash" },
    { sheet: "exp_other_cash",     db: "exp_other_cash" },
    { sheet: "exp_makro_bank",     db: "exp_makro_bank" },
    { sheet: "exp_other_bank",     db: "exp_other_bank" },
    { sheet: "hr_salary_cash",     db: "hr_salary_cash" },
    { sheet: "hr_salary_bank",     db: "hr_salary_bank" },
    { sheet: "hr_challenge_cash",  db: "hr_challenge_cash" },
    { sheet: "hr_service_charge_cash", db: "hr_service_charge_cash" },
    { sheet: "hr_accompte_cash",   db: "hr_advance_cash" },
    { sheet: "cash_end_day",       db: "cash_end_day" },
    { sheet: "cash_to_boss",       db: "cash_deposits" },
    { sheet: "cash_safe",          db: "cash_safe" },
  ],
};

const LAYOUTS = [LAYOUT_2027, LAYOUT_2026];

/**
 * Detect which layout a sheet uses. "Date" (any case) must exist for either;
 * the 2026 layout is identified by its snake_case sales headers, 2027 by the
 * human labels. Returns null when neither matches.
 */
export function detectSheetLayout(headersLower: string[]): SheetLayout | null {
  for (const layout of LAYOUTS) {
    const sheetHeaders = layout.columns.map((c) => c.sheet.toLowerCase());
    if (sheetHeaders.every((h) => headersLower.includes(h))) return layout;
  }
  return null;
}

/**
 * Which sheet headers MUST be present for a layout to import. The 2027 layout
 * tolerates the manual-control columns (Actual Safe Balance / Safe Adjustment)
 * being absent; everything else is required.
 */
export function requiredHeadersFor(layout: SheetLayout): string[] {
  if (layout.id === "2026") return layout.columns.map((c) => c.sheet);
  const optional = new Set(["Actual Safe Balance", "Safe Adjustment"]);
  return layout.columns.filter((c) => !optional.has(c.sheet)).map((c) => c.sheet);
}

// ── Back-compat aliases (used by the CSV import route and the sheet mirror) ──

/** Union of every layout's sheet headers, keyed by db column where unambiguous. */
export const IMPORT_COLUMNS = LAYOUT_2027.columns.map((c) => ({ csv: c.sheet, db: c.db as string }));
