import { describe, it, expect } from "vitest";
import { groupStoredReceipts, type StoredReceiptRow } from "./receipts-store";

function header(over: Partial<Parameters<typeof groupStoredReceipts>[0][number]> = {}) {
  return {
    account_key: "cap",
    store_id: "s1",
    location_id: "loc1",
    date: "2026-12-07",
    receipt_number: "1-100",
    time: "10:00",
    type: "SALE" as const,
    total: 1200,
    payments: [],
    employee_id: null,
    receipt_date: "2026-12-07T03:00:00Z",
    cancelled_at: null,
    ...over,
  };
}

function line(over: Partial<Parameters<typeof groupStoredReceipts>[1][number]> = {}) {
  return {
    account_key: "cap",
    store_id: "s1",
    date: "2026-12-07",
    receipt_number: "1-100",
    line_index: 0,
    item_id: "i1",
    item_name: "Latte",
    variant_name: null,
    quantity: 1,
    unit_price: 120,
    total_money: 120,
    ...over,
  };
}

describe("groupStoredReceipts", () => {
  it("assembles lines under their header, ordered by line_index", () => {
    const rows = groupStoredReceipts(
      [header()],
      [
        line({ line_index: 1, item_name: "Croissant" }),
        line({ line_index: 0, item_name: "Latte" }),
      ],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].line_items.map((l) => l.item_name)).toEqual(["Latte", "Croissant"]);
  });

  it("keeps tickets with no lines (line_items: [])", () => {
    const rows = groupStoredReceipts([header({ receipt_number: "1-101" })], []);
    expect(rows).toHaveLength(1);
    expect(rows[0].line_items).toEqual([]);
  });

  it("separates receipts sharing a receipt_number across accounts or dates", () => {
    const rows = groupStoredReceipts(
      [header(), header({ account_key: "samui", receipt_number: "1-100" })],
      [line(), line({ account_key: "samui", item_name: "Other" })],
    );
    expect(rows).toHaveLength(2);
    expect(rows[0].line_items).toHaveLength(1);
    expect(rows[1].line_items).toHaveLength(1);
    expect(rows[1].line_items[0].item_name).toBe("Other");
  });

  it("ignores orphan lines whose header is absent", () => {
    const rows = groupStoredReceipts([header()], [line({ receipt_number: "1-999" })]);
    expect(rows).toHaveLength(1);
    expect(rows[0].line_items).toEqual([]);
  });

  it("carries the header fields through", () => {
    const rows: StoredReceiptRow[] = groupStoredReceipts(
      [header({ type: "REFUND", total: 300, employee_id: "e1", cancelled_at: null })],
      [],
    );
    expect(rows[0].type).toBe("REFUND");
    expect(rows[0].total).toBe(300);
    expect(rows[0].employee_id).toBe("e1");
    expect(rows[0].location_id).toBe("loc1");
  });
});
