import { describe, expect, it } from "vitest";
import { parseDailyEntriesTab, parseDate } from "./lib";
import { detectSheetLayout, LAYOUT_2026, LAYOUT_2027, requiredHeadersFor } from "../import/columns";

const HEADERS_2027 = [
  "Date", "Drinks", "Tickets", "Snacks", "Merchandise", "Card Surcharge",
  "Total Sales (incl. VAT)", "VAT Amount", "Total Sales (excl. VAT)",
  "Cash", "QR Payment", "Credit Card", "Total Payments", "Payment Variance",
  "Staff Meals", "Food & Beverage", "Merchandise Purchase", "Animal Care",
  "Supplies & Maintenance", "Other Expenses", "Total POS Expenses",
  "Cash Expenses (Safe)", "Bank Expenses", "Total Expenses",
  "Salaries (Cash)", "Salaries (Bank)", "Challenge Rewards (Cash)", "Challenge Rewards (Bank)",
  "Service Charge (Cash)", "Service Charge (Bank)", "Salary Advances (Cash)", "Salary Advances (Bank)",
  "Total HR Cash", "Total HR Bank", "Total HR Payments",
  "Cash End of Day", "Cash Deposits", "Safe Balance", "Actual Safe Balance", "Safe Variance", "Safe Adjustment",
];

const HEADERS_2026 = [
  "date", "sales_drinks_net", "sales_ticket_net", "sales_snack_net", "sales_goodies_net",
  "sales_card_surcharge", "vat_7", "payment_cash", "payment_scan", "payment_credit_card",
  "exp_staff_food_cash", "exp_drinks_cash", "exp_goodies_cash", "exp_animals_cash",
  "exp_supply_cash", "exp_boss_fees_cash", "exp_other_cash", "exp_makro_bank", "exp_other_bank",
  "hr_salary_cash", "hr_salary_bank", "hr_challenge_cash", "hr_service_charge_cash",
  "hr_accompte_cash", "cash_end_day", "cash_to_boss", "cash_safe", "notes",
];

function row2027(cells: Record<string, string>): string[] {
  return HEADERS_2027.map((h) => cells[h] ?? "");
}

describe("detectSheetLayout", () => {
  it("detects the 2027 master layout", () => {
    expect(detectSheetLayout(HEADERS_2027.map((h) => h.toLowerCase()))).toBe(LAYOUT_2027);
  });

  it("detects the legacy 2026 layout", () => {
    expect(detectSheetLayout(HEADERS_2026.map((h) => h.toLowerCase()))).toBe(LAYOUT_2026);
  });

  it("returns null for an unknown layout", () => {
    expect(detectSheetLayout(["date", "foo", "bar"])).toBeNull();
  });

  it("2027 requires every input column but tolerates missing manual-control columns", () => {
    const required = requiredHeadersFor(LAYOUT_2027);
    expect(required).toContain("Drinks");
    expect(required).toContain("Bank Expenses");
    expect(required).not.toContain("Actual Safe Balance");
    expect(required).not.toContain("Safe Adjustment");
    expect(requiredHeadersFor(LAYOUT_2026)).toContain("sales_drinks_net");
  });
});

describe("parseDate", () => {
  it("parses the 2027 weekday format with an explicit year", () => {
    expect(parseDate("Fri, 01 Jan", 2027)).toBe("2027-01-01");
    expect(parseDate("Sat, 25 Dec", 2027)).toBe("2027-12-25");
  });

  it("parses the 2027 weekday format with the current year by default", () => {
    const year = new Date().getFullYear();
    expect(parseDate("Thu, 01 Jan")).toBe(`${year}-01-01`);
  });

  it("keeps parsing the legacy formats", () => {
    expect(parseDate("1 January 2026")).toBe("2026-01-01");
    expect(parseDate("01/01/2026")).toBe("2026-01-01");
    expect(parseDate("2026/01/01")).toBe("2026-01-01");
    expect(parseDate("January 1, 2026")).toBe("2026-01-01");
    expect(parseDate("2026-01-01")).toBe("2026-01-01");
    expect(parseDate("nonsense")).toBeNull();
  });
});

describe("parseDailyEntriesTab — 2027 layout", () => {
  const rows = [
    ["Capybara Coffee", "ACCOUNTING MASTER 2027"],
    ["Shop", "MASTER — specify branch"],
    ["Go to Today"],
    ["PERIOD", "SALES · TTC"],
    HEADERS_2027,
    row2027({ Date: "Fri, 01 Jan", Drinks: "1,500", "VAT Amount": "98.35", Cash: "2,000", "Bank Expenses": "450" }),
    row2027({ Date: "Sat, 02 Jan", Drinks: "1200.5", "QR Payment": "300", "Salaries (Bank)": "9500", "Actual Safe Balance": "1234.5" }),
    row2027({}), // empty row → skipped
  ];

  const tab = parseDailyEntriesTab(rows, { year: 2027 });

  it("detects the layout", () => {
    expect("error" in tab).toBe(false);
    if (!("error" in tab)) expect(tab.layout.id).toBe("2027");
  });

  it("maps the human labels onto the 2027 db columns", () => {
    if ("error" in tab) throw new Error(tab.error);
    expect(tab.rows).toHaveLength(2);
    const [day1, day2] = tab.rows;
    expect(day1.entryDate).toBe("2027-01-01");
    expect(day1.values.sales_drinks_ttc).toBe(1500);
    expect(day1.values.vat_amount).toBe(98.35);
    expect(day1.values.payment_cash).toBe(2000);
    expect(day1.values.exp_bank_expenses).toBe(450);
    expect(day2.values.payment_qr).toBe(300);
    expect(day2.values.hr_salary_bank).toBe(9500);
    expect(day2.values.actual_safe_balance).toBe(1234.5);
  });

  it("ignores the computed columns", () => {
    if ("error" in tab) throw new Error(tab.error);
    expect(tab.rows[0].values).not.toHaveProperty("sales_net_total");
    expect(Object.keys(tab.rows[0].values)).not.toContain("payment_variance");
  });

  it("skips empty rows", () => {
    if ("error" in tab) throw new Error(tab.error);
    expect(tab.skippedEmpty).toBe(1);
  });
});

describe("parseDailyEntriesTab — 2026 legacy layout", () => {
  const rows = [
    ["Location", "2026"],
    HEADERS_2026,
    ["2026-11-15", "960", "3200", "500", "150", "16", "283.01", "4290", "536", "0", "120", "0", "0", "0", "0", "0", "0", "450", "0", "0", "0", "0", "0", "0", "0", "2000", "8000", "some note"],
  ];

  const tab = parseDailyEntriesTab(rows);

  it("maps the legacy headers onto the 2027 db columns", () => {
    if ("error" in tab) throw new Error(tab.error);
    expect(tab.layout.id).toBe("2026");
    expect(tab.rows).toHaveLength(1);
    const [day] = tab.rows;
    expect(day.entryDate).toBe("2026-11-15");
    expect(day.values.sales_drinks_ttc).toBe(960);
    expect(day.values.sales_merchandise_ttc).toBe(150);
    expect(day.values.vat_amount).toBe(283.01);
    expect(day.values.payment_qr).toBe(536);
    expect(day.values.exp_staff_meals_cash).toBe(120);
    expect(day.values.exp_bank_expenses_makro).toBeUndefined();
    // legacy columns land on their legacy db names
    expect(day.values.exp_makro_bank).toBe(450);
    expect(day.values.exp_boss_fees_cash).toBe(0);
    expect(day.values.cash_deposits).toBe(2000);
    expect(day.notes).toBe("some note");
  });
});

describe("parseDailyEntriesTab — robustness", () => {
  it("errors when the header row has no 'date'", () => {
    expect(parseDailyEntriesTab([["foo"], ["bar"]])).toEqual({ error: "Header row with 'date' not found in first 5 rows" });
  });

  it("errors on an unknown layout", () => {
    expect(parseDailyEntriesTab([["date", "mystery"], ["2026-01-01", "1"]])).toMatchObject({ error: expect.stringContaining("Unrecognised sheet layout") });
  });

  it("reports unrecognised dates without dropping valid rows", () => {
    const rows = [
      HEADERS_2026,
      ["garbage", "1", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0"],
      ["2026-03-02", "2", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0"],
    ];
    const tab = parseDailyEntriesTab(rows);
    if ("error" in tab) throw new Error(tab.error);
    expect(tab.errors).toHaveLength(1);
    expect(tab.errors[0]).toContain("unrecognised date");
    expect(tab.rows).toHaveLength(1);
    expect(tab.rows[0].entryDate).toBe("2026-03-02");
  });

  it("parses European decimals (1.234,56) and plain dots", () => {
    const rows = [
      HEADERS_2026,
      ["2026-05-05", "1.234,56", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0"],
    ];
    const tab = parseDailyEntriesTab(rows);
    if ("error" in tab) throw new Error(tab.error);
    expect(tab.rows[0].values.sales_drinks_ttc).toBe(1234.56);
  });
});
