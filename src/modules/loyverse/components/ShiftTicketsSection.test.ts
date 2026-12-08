import { describe, it, expect } from "vitest";
import { sortTickets, type TicketSortKey } from "./ShiftTicketsSection";
import type { TicketRow } from "../lib/ticket-reconciliation";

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

const paymentMap = new Map([["cc", "Card"]]);

describe("sortTickets", () => {
  const rows: TicketRow[] = [
    ticket({ receipt_number: "1-4002", time: "09:16", type: "SALE", total: 1100, payments: [{ payment_type_id: "cc", money_amount: 1100 }] }),
    ticket({ receipt_number: "1-4000", time: "09:14", type: "REFUND", total: 300, payments: [{ name: "Cash", money_amount: 300 }] }),
    ticket({ receipt_number: "1-4001", time: "09:15", type: "CANCELLED", total: 900, payments: [{ payment_type_id: "zz", money_amount: 900 }] }),
  ];

  it.each<[TicketSortKey, string]>([
    ["time", "1-4000"],
    ["receipt", "1-4000"],
    ["type", "1-4001"],
    ["payment", "1-4002"],
    ["total", "1-4000"],
  ])("sorts by %s ascending", (key, first) => {
    expect(sortTickets(rows, key, 1, paymentMap)[0].receipt_number).toBe(first);
  });

  it("sorts descending when dir = -1", () => {
    expect(sortTickets(rows, "total", -1, paymentMap)[0].receipt_number).toBe("1-4002");
  });

  it("uses the payment map label for the payment column", () => {
    // cc → "Card" < "Cash" < "zz" (raw id)
    expect(sortTickets(rows, "payment", 1, paymentMap).map((r) => r.receipt_number)).toEqual([
      "1-4002",
      "1-4000",
      "1-4001",
    ]);
  });

  it("keeps refund totals negative for the total column", () => {
    const asc = sortTickets(rows, "total", 1, paymentMap).map((r) => r.total * (r.type === "REFUND" ? -1 : 1));
    expect(asc).toEqual([-300, 900, 1100]);
  });

  it("does not mutate the input", () => {
    const copy = [...rows];
    sortTickets(rows, "time", -1, paymentMap);
    expect(rows).toEqual(copy);
  });
});
