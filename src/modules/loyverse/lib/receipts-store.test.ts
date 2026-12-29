import { describe, it, expect } from "vitest";
import { diffReceiptLines, groupStoredReceipts, storedLineKey, type StoredLineRow, type StoredReceiptRow } from "./receipts-store";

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

// ── diffReceiptLines (écriture différentielle des lignes de tickets) ────────

const NOW = "2026-12-29T00:00:00.000Z";

function diffReceipt(over: Partial<StoredReceiptRow> & { receipt_number: string }): StoredReceiptRow {
  return {
    account_key: "a1",
    store_id: "s1",
    location_id: "loc-1",
    date: "2026-12-28",
    time: "12:00",
    type: "SALE",
    total: 100,
    payments: [],
    employee_id: null,
    receipt_date: null,
    cancelled_at: null,
    line_items: [],
    ...over,
  };
}

function storedLine(over: Partial<StoredLineRow> & { receipt_number: string; line_index: number }): StoredLineRow {
  return {
    account_key: "a1",
    store_id: "s1",
    date: "2026-12-28",
    item_id: "item-1",
    item_name: "Espresso",
    variant_name: null,
    quantity: 1,
    unit_price: 50,
    total_money: 50,
    ...over,
  };
}

describe("storedLineKey", () => {
  it("uniquely identifies a line", () => {
    const k = storedLineKey({ account_key: "a", store_id: "s", date: "d", receipt_number: "r", line_index: 2 });
    expect(k).toBe("a|s|d|r|2");
  });
});

describe("diffReceiptLines", () => {
  it("writes nothing when everything is unchanged", () => {
    const incoming = [diffReceipt({ receipt_number: "R1", line_items: [{ item_id: "item-1", item_name: "Espresso", variant_name: null, quantity: 1, unit_price: 50, total_money: 50 }] })];
    const existing = [storedLine({ receipt_number: "R1", line_index: 0 })];
    const diff = diffReceiptLines(existing, incoming, NOW);
    expect(diff.toUpsert).toEqual([]);
    expect(diff.staleIndexes.size).toBe(0);
  });

  it("writes only the changed line", () => {
    const incoming = [
      diffReceipt({
        receipt_number: "R1",
        line_items: [
          { item_id: "item-1", item_name: "Espresso", variant_name: null, quantity: 1, unit_price: 50, total_money: 50 },
          { item_id: "item-2", item_name: "Latte", variant_name: null, quantity: 2, unit_price: 60, total_money: 120 },
        ],
      }),
    ];
    const existing = [
      storedLine({ receipt_number: "R1", line_index: 0 }),
      storedLine({ receipt_number: "R1", line_index: 1, item_id: "item-2", item_name: "Latte", quantity: 1, unit_price: 60, total_money: 60 }),
    ];
    const diff = diffReceiptLines(existing, incoming, NOW);
    expect(diff.toUpsert).toHaveLength(1);
    expect(diff.toUpsert[0]).toMatchObject({ line_index: 1, quantity: 2, total_money: 120, fetched_at: NOW });
    expect(diff.staleIndexes.size).toBe(0);
  });

  it("flags stale line indexes when the POS removed a line", () => {
    const incoming = [diffReceipt({ receipt_number: "R1", line_items: [{ item_id: "item-1", item_name: "Espresso", variant_name: null, quantity: 1, unit_price: 50, total_money: 50 }] })];
    const existing = [
      storedLine({ receipt_number: "R1", line_index: 0 }),
      storedLine({ receipt_number: "R1", line_index: 1, item_id: "item-3" }),
      storedLine({ receipt_number: "R1", line_index: 2, item_id: "item-4" }),
    ];
    const diff = diffReceiptLines(existing, incoming, NOW);
    expect(diff.toUpsert).toEqual([]);
    const stale = diff.staleIndexes.get("a1|s1|2026-12-28|R1");
    expect(stale).toEqual([1, 2]);
  });

  it("inserts new receipts' lines and deletes all lines of emptied tickets", () => {
    const incoming = [
      diffReceipt({ receipt_number: "R2", line_items: [{ item_id: "item-9", item_name: "Cappuccino", variant_name: "FULL PRICE(no drink)", quantity: 3, unit_price: 70, total_money: 210 }] }),
      diffReceipt({ receipt_number: "R3" }),
    ];
    const existing = [storedLine({ receipt_number: "R3", line_index: 0, item_id: "item-old" })];
    const diff = diffReceiptLines(existing, incoming, NOW);
    expect(diff.toUpsert).toHaveLength(1);
    expect(diff.toUpsert[0]).toMatchObject({ receipt_number: "R2", line_index: 0, quantity: 3 });
    expect(diff.staleIndexes.get("a1|s1|2026-12-28|R3")).toEqual([0]);
    expect(diff.staleIndexes.has("a1|s1|2026-12-28|R2")).toBe(false);
  });

  it("treats a quantity change from 0 to 0.5 as a change (float equality is exact)", () => {
    const incoming = [diffReceipt({ receipt_number: "R1", line_items: [{ item_id: "item-1", item_name: "Espresso", variant_name: null, quantity: 0.5, unit_price: 50, total_money: 25 }] })];
    const existing = [storedLine({ receipt_number: "R1", line_index: 0, quantity: 0, total_money: 0 })];
    const diff = diffReceiptLines(existing, incoming, NOW);
    expect(diff.toUpsert).toHaveLength(1);
  });
});
