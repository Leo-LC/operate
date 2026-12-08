import { describe, it, expect } from "vitest";
import { sumTicketPayments, reconcilePayments } from "./ticket-reconciliation";
import type { TicketRow } from "./ticket-reconciliation";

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

describe("sumTicketPayments", () => {
  it("sums payments per payment type", () => {
    const tickets = [
      ticket({
        receipt_number: "R1",
        payments: [{ payment_type_id: "cc", money_amount: 100 }, { payment_type_id: "cash", money_amount: 50 }],
      }),
      ticket({
        receipt_number: "R2",
        payments: [{ payment_type_id: "cc", money_amount: 200 }],
      }),
    ];
    const m = sumTicketPayments(tickets);
    expect(m.get("cc")).toBe(300);
    expect(m.get("cash")).toBe(50);
  });

  it("negates refunds", () => {
    const tickets = [
      ticket({ receipt_number: "R1", payments: [{ payment_type_id: "cc", money_amount: 100 }] }),
      ticket({ receipt_number: "R2", type: "REFUND", payments: [{ payment_type_id: "cc", money_amount: 30 }] }),
    ];
    expect(sumTicketPayments(tickets).get("cc")).toBe(70);
  });

  it("excludes cancelled receipts entirely", () => {
    const tickets = [
      ticket({ receipt_number: "R1", payments: [{ payment_type_id: "cc", money_amount: 100 }] }),
      ticket({ receipt_number: "R2", type: "CANCELLED", payments: [{ payment_type_id: "cc", money_amount: 999 }] }),
    ];
    expect(sumTicketPayments(tickets).get("cc")).toBe(100);
  });

  it("falls back to payment name when the type id is missing", () => {
    const tickets = [ticket({ payments: [{ name: "Cash", money_amount: 40 }] })];
    expect(sumTicketPayments(tickets).get("Cash")).toBe(40);
  });
});

describe("reconcilePayments", () => {
  it("diffs tickets against shift lines and sorts the biggest gap first", () => {
    const tickets = [
      ticket({ receipt_number: "R1", payments: [{ payment_type_id: "cc", money_amount: 470 }] }),
      ticket({ receipt_number: "R2", payments: [{ payment_type_id: "cash", money_amount: 300 }] }),
    ];
    const shiftPayments = [
      { id: "cc", label: "Credit card", amount: 500 },
      { id: "cash", label: "Cash", amount: 300 },
    ];
    const rows = reconcilePayments(tickets, shiftPayments, new Map([["cc", "Credit card"]]));
    expect(rows).toHaveLength(2);
    expect(rows[0].id).toBe("cc");
    expect(rows[0].diff).toBe(-30);
    expect(rows[1].diff).toBe(0);
    expect(rows[0].label).toBe("Credit card");
  });

  it("keeps a payment type present on only one side", () => {
    const rows = reconcilePayments(
      [ticket({ payments: [{ payment_type_id: "scan", money_amount: 80 }] })],
      [],
      new Map(),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: "scan", ticketsTotal: 80, shiftTotal: 0, diff: 80 });
  });

  it("rounds float noise to 2 decimals", () => {
    const tickets = [ticket({ payments: [{ payment_type_id: "cc", money_amount: 0.1 }] })];
    const rows = reconcilePayments(tickets, [{ id: "cc", label: "CC", amount: 0.3 }], new Map());
    expect(rows[0].diff).toBe(-0.2);
  });
});
