import type { DailyEntry } from "@/modules/accounting/types";
import {
  salesNetTotal,
  paymentDelta,
  expCashTotal,
  expBankTotal,
  expTotal,
  hrTotal,
} from "@/modules/accounting/types";

// ── Field & section config ────────────────────────────────────────────────────

export type CalcKey =
  | "__sales_net__"
  | "__payment_delta__"
  | "__exp_cash_total__"
  | "__exp_bank_total__"
  | "__exp_total__"
  | "__hr_total__";

export type FieldKey = keyof DailyEntry | CalcKey;

export interface AccountingField {
  key: FieldKey;
  label: string;
  shortLabel: string;
  calculated: boolean;
  visibleInOverview: boolean;
  exportable: boolean;
}

export interface AccountingSection {
  id: "sales" | "payments" | "expenses" | "hr" | "treasury";
  label: string;
  headerBg: string;
  headerColor: string;
  fields: AccountingField[];
}

export function resolveField(entry: DailyEntry, key: FieldKey): number {
  switch (key as CalcKey) {
    case "__sales_net__":      return salesNetTotal(entry);
    case "__payment_delta__":  return paymentDelta(entry);
    case "__exp_cash_total__": return expCashTotal(entry);
    case "__exp_bank_total__": return expBankTotal(entry);
    case "__exp_total__":      return expTotal(entry);
    case "__hr_total__":       return hrTotal(entry);
    default:
      return (entry as unknown as Record<string, number>)[key as string] ?? 0;
  }
}

export const DAILY_ENTRY_SECTIONS: AccountingSection[] = [
  {
    id: "sales",
    label: "Sales",
    headerBg: "var(--good-soft)",
    headerColor: "var(--good)",
    fields: [
      { key: "sales_drinks_ttc",       label: "Drinks",          shortLabel: "Drinks",      calculated: false, visibleInOverview: false, exportable: true },
      { key: "sales_ticket_ttc",       label: "Tickets",         shortLabel: "Tickets",     calculated: false, visibleInOverview: false, exportable: true },
      { key: "sales_snack_ttc",        label: "Snacks",          shortLabel: "Snacks",      calculated: false, visibleInOverview: false, exportable: true },
      { key: "sales_merchandise_ttc",  label: "Merchandise",     shortLabel: "Merch",       calculated: false, visibleInOverview: false, exportable: true },
      { key: "sales_card_surcharge",   label: "Card Surcharge",  shortLabel: "Surcharge",   calculated: false, visibleInOverview: false, exportable: true },
      { key: "__sales_net__",          label: "Total Sales (incl. VAT)", shortLabel: "Total", calculated: true, visibleInOverview: true, exportable: true },
    ],
  },
  {
    id: "payments",
    label: "Payment Methods",
    headerBg: "var(--info-soft)",
    headerColor: "var(--info)",
    fields: [
      { key: "vat_amount",          label: "VAT Amount",        shortLabel: "VAT",       calculated: false, visibleInOverview: false, exportable: true },
      { key: "payment_cash",        label: "Cash",              shortLabel: "Cash",      calculated: false, visibleInOverview: true,  exportable: true },
      { key: "payment_qr",          label: "QR Payment",        shortLabel: "QR",        calculated: false, visibleInOverview: true,  exportable: true },
      { key: "payment_credit_card", label: "Credit Card",       shortLabel: "CC",        calculated: false, visibleInOverview: true,  exportable: true },
      { key: "__payment_delta__",   label: "Payment Variance",  shortLabel: "Δ Pay",     calculated: true,  visibleInOverview: true,  exportable: true },
    ],
  },
  {
    id: "expenses",
    label: "Expenses",
    headerBg: "var(--warn-soft)",
    headerColor: "var(--warn)",
    fields: [
      { key: "exp_staff_meals_cash",         label: "Staff Meals",            shortLabel: "Staff meals", calculated: false, visibleInOverview: false, exportable: true },
      { key: "exp_fnb_cash",                 label: "Food & Beverage",        shortLabel: "F&B",         calculated: false, visibleInOverview: false, exportable: true },
      { key: "exp_merchandise_cash",         label: "Merchandise Purchase",   shortLabel: "Merch",       calculated: false, visibleInOverview: false, exportable: true },
      { key: "exp_animal_care_cash",         label: "Animal Care",            shortLabel: "Animals",     calculated: false, visibleInOverview: false, exportable: true },
      { key: "exp_supplies_maintenance_cash", label: "Supplies & Maintenance", shortLabel: "Supplies",   calculated: false, visibleInOverview: false, exportable: true },
      { key: "exp_other_cash",               label: "Other Expenses",         shortLabel: "Other",       calculated: false, visibleInOverview: false, exportable: true },
      { key: "__exp_cash_total__",           label: "Cash Expenses (Safe)",   shortLabel: "Cash tot",    calculated: true,  visibleInOverview: true,  exportable: true },
      { key: "exp_bank_expenses",            label: "Bank Expenses",          shortLabel: "Bank",        calculated: false, visibleInOverview: false, exportable: true },
      { key: "__exp_total__",                label: "Total Expenses",         shortLabel: "Total exp",   calculated: true,  visibleInOverview: false, exportable: true },
    ],
  },
  {
    id: "hr",
    label: "HR Payments",
    headerBg: "var(--bad-soft)",
    headerColor: "var(--bad)",
    fields: [
      { key: "hr_salary_cash",          label: "Salaries (Cash)",           shortLabel: "Salary",    calculated: false, visibleInOverview: false, exportable: true },
      { key: "hr_salary_bank",          label: "Salaries (Bank)",           shortLabel: "Sal. bank", calculated: false, visibleInOverview: false, exportable: true },
      { key: "hr_challenge_cash",       label: "Challenge Rewards (Cash)",  shortLabel: "Challenge", calculated: false, visibleInOverview: false, exportable: true },
      { key: "hr_challenge_bank",       label: "Challenge Rewards (Bank)",  shortLabel: "Chal. bank", calculated: false, visibleInOverview: false, exportable: true },
      { key: "hr_service_charge_cash",  label: "Service Charge (Cash)",     shortLabel: "Svc chg",   calculated: false, visibleInOverview: false, exportable: true },
      { key: "hr_service_charge_bank",  label: "Service Charge (Bank)",     shortLabel: "Svc bank",  calculated: false, visibleInOverview: false, exportable: true },
      { key: "hr_advance_cash",         label: "Salary Advances (Cash)",    shortLabel: "Advance",   calculated: false, visibleInOverview: false, exportable: true },
      { key: "hr_advance_bank",         label: "Salary Advances (Bank)",    shortLabel: "Adv. bank", calculated: false, visibleInOverview: false, exportable: true },
      { key: "__hr_total__",            label: "Total HR Payments",         shortLabel: "HR",        calculated: true,  visibleInOverview: true,  exportable: true },
    ],
  },
  {
    id: "treasury",
    label: "Treasury",
    headerBg: "var(--bronze-soft)",
    headerColor: "var(--bronze)",
    fields: [
      { key: "cash_end_day",   label: "Cash End of Day", shortLabel: "EOD cash",   calculated: true,  visibleInOverview: false, exportable: true },
      { key: "cash_deposits",  label: "Cash Deposits",   shortLabel: "Deposits",   calculated: false, visibleInOverview: true,  exportable: true },
      { key: "cash_safe",      label: "Safe Balance",    shortLabel: "Safe",       calculated: true,  visibleInOverview: true,  exportable: true },
    ],
  },
];

export const ALL_DAILY_FIELDS: AccountingField[] = DAILY_ENTRY_SECTIONS.flatMap((s) => s.fields);
export const OVERVIEW_FIELDS: AccountingField[] = ALL_DAILY_FIELDS.filter((f) => f.visibleInOverview);

// ── Ownership : Loyverse = vérité ventes/paiements/TVA ────────────────────────
// Ces champs sont consolidés par le write-back quotidien, jamais saisis à la main.
export const LOYVERSE_OWNED_FIELDS = [
  "sales_drinks_ttc",
  "sales_ticket_ttc",
  "sales_snack_ttc",
  "sales_merchandise_ttc",
  "sales_card_surcharge",
  "vat_amount",
  "payment_cash",
  "payment_qr",
  "payment_credit_card",
] as const;
export type LoyverseOwnedField = (typeof LOYVERSE_OWNED_FIELDS)[number];

// ── Monthly fixed expense category (loaded dynamically from DB) ───────────────

export interface MonthlyExpenseCategory {
  key: string;
  label: string;
  sort_order: number;
}
