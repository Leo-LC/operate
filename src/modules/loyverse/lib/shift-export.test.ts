import { describe, it, expect } from "vitest";
import { csvCell, toCsv, buildTicketsCsv, buildReconciliationCsv, buildShiftSummaryCsv, shiftFilename } from "./shift-export";
import type { TicketRow } from "./ticket-reconciliation";
import type { ReconciliationRow } from "./ticket-reconciliation";

function ticket(partial: Partial<TicketRow>): TicketRow {
  return {
    account_key: "cap",
    store_id: "s1",
    location_id: null,
    date: "2026-12-06",
    receipt_number: "R1",
    time: "10:00",
    type: "SALE",
    total: 0,
    payments: [],
    ...partial,
  };
}

describe("csvCell", () => {
  it("quotes separators, quotes and newlines", () => {
    expect(csvCell("plain")).toBe("plain");
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("line\nbreak")).toBe('"line\nbreak"');
    expect(csvCell(null)).toBe("");
    expect(csvCell(12.5)).toBe("12.5");
  });
});

describe("toCsv", () => {
  it("joins cells with commas and rows with newlines", () => {
    expect(toCsv([["a", "b"], [1, 2]])).toBe("a,b\n1,2");
  });
});

describe("buildTicketsCsv", () => {
  it("emits one row per payment and honors the payment filter", () => {
    const tickets = [
      ticket({
        receipt_number: "R1",
        total: 300,
        payments: [
          { payment_type_id: "cash", money_amount: 100 },
          { payment_type_id: "cc", money_amount: 200 },
        ],
      }),
      ticket({ receipt_number: "R2", total: 50, payments: [{ payment_type_id: "cash", money_amount: 50 }] }),
    ];
    const all = buildTicketsCsv(tickets, { date: "2026-12-06", shop: "Ekkamai", paymentMap: new Map([["cc", "Credit card"]]) });
    const lines = all.split("\n");
    expect(lines[0]).toBe("date,time,receipt_number,type,ticket_total,payment_type,payment_amount");
    expect(lines).toHaveLength(4); // header + 3 payments
    expect(lines[2]).toContain("Credit card"); // paymentMap label wins

    const cashOnly = buildTicketsCsv(tickets, {
      date: "2026-12-06",
      shop: "Ekkamai",
      paymentFilterId: "cash",
      paymentMap: new Map(),
    });
    expect(cashOnly.split("\n")).toHaveLength(3); // header + 2 cash payments
  });

  it("keeps a ticket without payments as one row", () => {
    const csv = buildTicketsCsv([ticket({ total: 10 })], { date: "d", shop: "s", paymentMap: new Map() });
    expect(csv.split("\n")).toHaveLength(2);
  });
});

describe("buildReconciliationCsv", () => {
  it("writes totals and diff with 2 decimals", () => {
    const rows: ReconciliationRow[] = [
      { id: "cc", label: "Credit card", ticketsTotal: 470, shiftTotal: 500, diff: -30 },
    ];
    expect(buildReconciliationCsv(rows)).toBe(
      "payment_type,tickets_total,shift_total,diff_tickets_minus_shift\nCredit card,470.00,500.00,-30.00",
    );
  });
});

describe("buildShiftSummaryCsv", () => {
  it("covers sales, payments, cash control and movements", () => {
    const csv = buildShiftSummaryCsv({
      date: "2026-12-06",
      shop: "Ekkamai",
      sales: { gross_sales: 1000, discounts: null, refunds: null, net_sales: 950, taxes: 50, surcharge: null },
      payments: [{ id: "cash", label: "Cash", amount: 950 }],
      cash: {
        starting_cash: 500,
        cash_payments: 950,
        paid_in: 0,
        paid_out: 100,
        cash_refunds: 0,
        expected_cash: 1350,
        actual_cash: 1340,
        difference: -10,
      },
      movements: [{ kind: "out", label: "Pay out", reason: "Supplies", amount: 100 }],
    });
    expect(csv).toContain("sales,Net sales,950.00");
    expect(csv).toContain("payments,Cash,950.00");
    expect(csv).toContain("cash control,Cash difference,-10.00");
    expect(csv).toContain("cash movements,Pay out — Supplies,100.00");
    expect(csv).not.toContain("Discounts"); // null values are omitted, not faked
  });
});

describe("shiftFilename", () => {
  it("slugifies the shop", () => {
    expect(shiftFilename("2026-12-06", "Ekkamai!", "tickets")).toBe("tickets-2026-12-06-ekkamai.csv");
    expect(shiftFilename("2026-12-06", "", "summary")).toBe("summary-2026-12-06.csv");
  });
});
