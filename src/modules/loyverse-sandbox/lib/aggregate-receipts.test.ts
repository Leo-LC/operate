import { describe, expect, it } from "vitest";
import {
  aggregateReceipts,
  buildFieldDiffs,
  buildItemCategoryMap,
  computeCoverage,
  dateRangeForDay,
} from "./aggregate-receipts";
import { isSamuiSnackItem, lineBucketOverride, resolveSalesBucket, resolveSalesBucketForSamui, isAdultEntryItem } from "../mapping-config";
import type { LoyverseReceipt } from "../types";

function mkReceipt(overrides: Partial<LoyverseReceipt> = {}): LoyverseReceipt {
  return {
    receipt_number: "R-001",
    receipt_type: "SALE",
    receipt_date: "2026-08-23T10:00:00.000Z",
    created_at: "2026-08-23T10:00:00.000Z",
    store_id: "store-1",
    total_tax: 0,
    surcharge: 0,
    cancelled_at: null,
    line_items: [],
    payments: [],
    ...overrides,
  };
}

describe("aggregateReceipts", () => {
  const itemCategoryMap = new Map<string, string | null>([
    ["item-drink", "cat-drinks"],
    ["item-ticket", "cat-ticket"],
    ["item-snack", "cat-snack"],
  ]);
  const categoryNames = new Map<string, string>([
    ["cat-drinks", "Drinks"],
    ["cat-ticket", "Ticket Entry"],
    ["cat-snack", "Snacks"],
  ]);

  it("aggregates a single sale into drinks bucket and payment cash", () => {
    const receipts: LoyverseReceipt[] = [
      mkReceipt({
        line_items: [{ item_id: "item-drink", item_name: "Coffee", total_money: 100, quantity: 1 }],
        payments: [{ type: "cash", name: "Cash", money_amount: 100 }],
        total_tax: 7,
        surcharge: 2,
      }),
    ];
    const { proposed, challenges, meta } = aggregateReceipts(receipts, "2026-08-23", "store-1", itemCategoryMap, categoryNames);
    expect(proposed.sales_drinks_ttc).toBe(100);
    expect(challenges.drinks_sold).toBe(1);
    expect(proposed.vat_amount).toBe(7);
    expect(proposed.sales_card_surcharge).toBe(2);
    expect(proposed.payment_cash).toBe(100);
    expect(challenges.entry_count).toBe(1);
    expect(meta.receipt_count).toBe(1);
    expect(meta.sale_count).toBe(1);
  });

  it("negates amounts for REFUND receipts (VAT, buckets, payments, snacks)", () => {
    const receipts: LoyverseReceipt[] = [
      mkReceipt({
        receipt_type: "REFUND",
        line_items: [{ item_id: "item-snack", item_name: "Snack", total_money: 50, quantity: 2 }],
        payments: [{ type: "cash", name: "Cash", money_amount: 50 }],
        total_tax: 3,
      }),
    ];
    const { proposed, challenges, meta } = aggregateReceipts(receipts, "2026-08-23", "store-1", itemCategoryMap, categoryNames);
    expect(proposed.sales_snack_ttc).toBe(-50);
    expect(proposed.vat_amount).toBe(-3);
    expect(proposed.payment_cash).toBe(-50);
    expect(challenges.snacks_sold).toBe(0);
    expect(challenges.entry_count).toBe(-1);
    expect(meta.refund_count).toBe(1);
  });

  it("ignores cancelled receipts entirely (not counted, no amounts)", () => {
    const receipts: LoyverseReceipt[] = [
      mkReceipt({ cancelled_at: "2026-08-23T11:00:00.000Z", line_items: [{ item_id: "item-drink", total_money: 999 }], total_tax: 999 }),
      mkReceipt({ line_items: [{ item_id: "item-drink", total_money: 10 }], total_tax: 1 }),
    ];
    const { proposed, meta } = aggregateReceipts(receipts, "2026-08-23", "store-1", itemCategoryMap, categoryNames);
    expect(proposed.sales_drinks_ttc).toBe(10);
    expect(proposed.vat_amount).toBe(1);
    expect(meta.cancelled_count).toBe(1);
    expect(meta.receipt_count).toBe(1);
  });

  it("distributes line items across all sales buckets via category names", () => {
    const receipts: LoyverseReceipt[] = [
      mkReceipt({
        line_items: [
          { item_id: "item-drink", total_money: 10 },
          { item_id: "item-ticket", total_money: 20 },
          { item_id: "item-snack", total_money: 30, quantity: 3 },
          { item_id: "unknown-item", item_name: "T-Shirt Merch", total_money: 40 },
        ],
      }),
    ];
    const map = new Map<string, string | null>([
      ["item-drink", "cat-drinks"],
      ["item-ticket", "cat-ticket"],
      ["item-snack", "cat-snack"],
    ]);
    const cats = new Map<string, string>([
      ["cat-drinks", "Drinks"],
      ["cat-ticket", "Ticket"],
      ["cat-snack", "Snacks & Food"],
    ]);
    const { proposed, challenges } = aggregateReceipts(receipts, "2026-08-23", "store-1", map, cats);
    expect(proposed.sales_drinks_ttc).toBe(10);
    expect(proposed.sales_ticket_ttc).toBe(20);
    expect(proposed.sales_snack_ttc).toBe(30);
    expect(proposed.sales_merchandise_ttc).toBe(40);
    expect(challenges.snacks_sold).toBe(3);
  });

  it("counts drinks_sold from drink quantity, clamps to 0 after refunds", () => {
    const receipts: LoyverseReceipt[] = [
      mkReceipt({ line_items: [{ item_id: "item-drink", total_money: 60, quantity: 4 }] }),
      mkReceipt({ receipt_type: "REFUND", line_items: [{ item_id: "item-drink", total_money: 60, quantity: 5 }] }),
    ];
    const { challenges } = aggregateReceipts(receipts, "2026-08-23", "store-1", itemCategoryMap, categoryNames);
    expect(challenges.drinks_sold).toBe(0);
  });

  it("counts snacks_sold from snack quantity, clamps to 0 after refunds", () => {
    const receipts: LoyverseReceipt[] = [
      mkReceipt({ line_items: [{ item_id: "item-snack", total_money: 30, quantity: 5 }] }),
      mkReceipt({ receipt_type: "REFUND", line_items: [{ item_id: "item-snack", total_money: 30, quantity: 5 }] }),
      mkReceipt({ receipt_type: "REFUND", line_items: [{ item_id: "item-snack", total_money: 30, quantity: 1 }] }),
    ];
    const { challenges } = aggregateReceipts(receipts, "2026-08-23", "store-1", itemCategoryMap, categoryNames);
    expect(challenges.snacks_sold).toBe(0);
  });

  it("buckets payments by type/name keywords and counts unmapped", () => {
    const receipts: LoyverseReceipt[] = [
      mkReceipt({
        payments: [
          { type: "cash", money_amount: 100 },
          { type: "qr", name: "PromptPay", money_amount: 50 },
          { type: "card", name: "Visa", money_amount: 70 },
          { type: "unknown", name: "Mystery", money_amount: 9 },
        ],
      }),
    ];
    const { proposed, meta } = aggregateReceipts(receipts, "2026-08-23", "store-1", itemCategoryMap, categoryNames);
    expect(proposed.payment_cash).toBe(100);
    expect(proposed.payment_qr).toBe(50);
    expect(proposed.payment_credit_card).toBe(70);
    expect(meta.unmapped_payments).toBe(1);
  });

  it("filters by store_id and date (receipt_date slice)", () => {
    const receipts: LoyverseReceipt[] = [
      mkReceipt({ store_id: "store-1", receipt_date: "2026-08-23T23:00:00+07:00", line_items: [{ item_id: "item-drink", total_money: 10 }] }),
      mkReceipt({ store_id: "store-1", receipt_date: "2026-08-24T01:00:00+07:00", line_items: [{ item_id: "item-drink", total_money: 99 }] }),
      mkReceipt({ store_id: "store-2", receipt_date: "2026-08-23T12:00:00+07:00", line_items: [{ item_id: "item-drink", total_money: 99 }] }),
    ];
    const { proposed } = aggregateReceipts(receipts, "2026-08-23", "store-1", itemCategoryMap, categoryNames);
    expect(proposed.sales_drinks_ttc).toBe(10);
  });

  it("counts unmapped line items when bucket resolves to other", () => {
    const receipts: LoyverseReceipt[] = [
      mkReceipt({ line_items: [{ item_id: "item-unknown", item_name: "Unmapped Thing", total_money: 123 }] }),
    ];
    const { meta } = aggregateReceipts(receipts, "2026-08-23", "store-1", new Map(), new Map());
    expect(meta.unmapped_line_items).toBe(1);
  });

  it("excludes free kid entries from tickets_sold but keeps their (zero) sales (Dec 2026)", () => {
    const receipts: LoyverseReceipt[] = [
      mkReceipt({
        line_items: [
          { item_id: "item-ticket", item_name: "Kid Free", total_money: 0, quantity: 1 },
          { item_id: "item-ticket", item_name: "Child gratuit", total_money: 0, quantity: 1 },
          { item_id: "item-ticket", item_name: "Adult", total_money: 180, quantity: 1 },
          { item_id: "item-ticket", item_name: "Kid", total_money: 90, quantity: 1 },
        ],
      }),
    ];
    const { challenges, proposed } = aggregateReceipts(receipts, "2026-08-23", "store-1", itemCategoryMap, categoryNames);
    expect(challenges.tickets_sold).toBe(2);
    expect(challenges.entry_count).toBe(1); // receipt-level count (1 receipt), untouched by the kid-free filter
    expect(proposed.sales_ticket_ttc).toBe(270);
  });
});

describe("snacks → Animal food rename (Sept 2026)", () => {
  it("resolves renamed category 'Animal food' to snack (generic resolver)", () => {
    expect(resolveSalesBucket("cat-x", "Animal food", "Animal food")).toBe("snack");
    expect(resolveSalesBucket("cat-x", "Snacks", "Snack 100")).toBe("snack");
    expect(resolveSalesBucket("cat-x", "SNACKS", "AD CAPY SNACK")).toBe("snack");
  });

  it("resolves renamed items by item name even with null category", () => {
    expect(resolveSalesBucket(null, null, "ANIMAL FOOD 100")).toBe("snack");
    expect(resolveSalesBucket(null, null, "A.ANIMAL FOOD 100")).toBe("snack");
    expect(resolveSalesBucket(null, null, "A.Snack 100")).toBe("snack");
  });

  it("resolves drink-ish item names to drinks even without a catalog category", () => {
    // Rapprochement entrées(discount) ↔ boissons : tout ce qui se boit compte,
    // même si l'item n'est plus dans le catalogue (item_id inconnu → nom seul).
    expect(resolveSalesBucket(null, null, "Smoothie")).toBe("drinks");
    expect(resolveSalesBucket(null, null, "Ice Cream 2 Scoops")).toBe("drinks");
    expect(resolveSalesBucket(null, null, "ICECREAM 1 SCOOP")).toBe("drinks");
    expect(resolveSalesBucket(null, null, "Mango Juice")).toBe("drinks");
    expect(resolveSalesBucket(null, null, "Italian Soda")).toBe("drinks");
    expect(resolveSalesBucket(null, null, "Fresh Coconut")).toBe("drinks");
    expect(resolveSalesBucket(null, null, "Latte")).toBe("drinks");
  });

  it("matches Samui snack items legacy ('A Snacks') and renamed ('Animal food')", () => {
    expect(isSamuiSnackItem("A Snacks")).toBe(true);
    expect(isSamuiSnackItem("Animal food")).toBe(true);
    expect(isSamuiSnackItem("A.ANIMAL FOOD 100")).toBe(true);
    expect(isSamuiSnackItem("D.water")).toBe(false);
    expect(isSamuiSnackItem("A ENTRY adult")).toBe(false);
  });

  it("aggregates Samui renamed snack item to snack (not other)", () => {
    const receipts: LoyverseReceipt[] = [
      mkReceipt({
        receipt_date: "2026-09-10T10:00:00.000Z",
        created_at: "2026-09-10T10:00:00.000Z",
        line_items: [
          { item_id: "item-af", item_name: "Animal food", total_money: 200, quantity: 2 },
          { item_id: "item-entry", item_name: "A ENTRY adult", total_money: 400, quantity: 1 },
        ],
      }),
    ];
    const map = new Map<string, string | null>([
      ["item-af", "cat-af"],
      ["item-entry", "cat-drinks"],
    ]);
    const cats = new Map<string, string>([
      ["cat-af", "Animal food"],
      ["cat-drinks", "Drinks"],
    ]);
    const { proposed, challenges, meta } = aggregateReceipts(receipts, "2026-09-10", "store-1", map, cats, { isSamui: true });
    expect(proposed.sales_snack_ttc).toBe(200);
    expect(proposed.sales_ticket_ttc).toBe(400);
    expect(challenges.snacks_sold).toBe(2);
    expect(challenges.tickets_sold).toBe(1);
    expect(meta.unmapped_line_items).toBe(0);
  });

  it("aggregates new Samui POS (Nov 2026) 'Adult'/'Kid' under Ticket without unmapped", () => {
    const receipts: LoyverseReceipt[] = [
      mkReceipt({
        receipt_date: "2026-11-21T03:00:00.000Z",
        created_at: "2026-11-21T03:00:00.000Z",
        line_items: [
          { item_id: "item-adult", item_name: "Adult", total_money: 400, quantity: 1 },
          { item_id: "item-kid", item_name: "Kid", total_money: 200, quantity: 1 },
          { item_id: "item-af", item_name: "Animal Food", total_money: 100, quantity: 1 },
        ],
      }),
    ];
    const map = new Map<string, string | null>([
      ["item-adult", "cat-ticket"],
      ["item-kid", "cat-ticket"],
      ["item-af", "cat-snacks"],
    ]);
    const cats = new Map<string, string>([
      ["cat-ticket", "Ticket"],
      ["cat-snacks", "Snacks"],
    ]);
    const { proposed, challenges, meta } = aggregateReceipts(receipts, "2026-11-21", "store-1", map, cats, { isSamui: true });
    expect(proposed.sales_ticket_ttc).toBe(600);
    expect(proposed.sales_snack_ttc).toBe(100);
    expect(challenges.tickets_sold).toBe(2);
    expect(challenges.snacks_sold).toBe(1);
    expect(meta.unmapped_line_items).toBe(0);
  });

  it("keeps Samui legacy 'A Snacks' resolving to snack", () => {
    expect(resolveSalesBucketForSamui("cat-drinks", "Drinks", "A Snacks")).toBe("snack");
    expect(resolveSalesBucketForSamui("cat-drinks", "Drinks", "A ENTRY child")).toBe("ticket");
    // guard preserved: category-based snacks under a non-standard category name still ignored for Samui
    expect(resolveSalesBucketForSamui("cat-x", "Random", "Random bar")).toBe("other");
  });

  it("trusts standardized 'Ticket'/'Snacks' categories (new POS, Nov 2026)", () => {
    // New POS items: "Adult"/"Kid" entries under "Ticket", "Animal Food" under "Snacks".
    expect(resolveSalesBucketForSamui("cat-t", "Ticket", "Adult")).toBe("ticket");
    expect(resolveSalesBucketForSamui("cat-t", "Ticket", "Kid")).toBe("ticket");
    expect(resolveSalesBucketForSamui("cat-s", "Snacks", "Animal Food")).toBe("snack");
    // standardized drink/merch/fee keep the generic behavior
    expect(resolveSalesBucketForSamui("cat-d", "Drink", "Cappuccino")).toBe("drinks");
    expect(resolveSalesBucketForSamui("cat-m", "Merch", "Plush")).toBe("goodies");
    expect(resolveSalesBucketForSamui("cat-f", "Fee", "Card Fee 3%")).toBe("surcharge");
  });

  it("keeps Capy merch as goodies, Capy snack as snack", () => {
    expect(resolveSalesBucket("cat-m", "Merch", "A Capy 150")).toBe("goodies");
    expect(resolveSalesBucket("cat-s", "SNACKS", "AD CAPY SNACK")).toBe("snack");
  });

  it("buckets uncategorized (deleted) merch items as goodies, not other (Silom 2026-09-28)", () => {
    // "Football keychain" was deleted from the catalog (category_id null) and
    // fell into unmapped/other → goodies read 2,540 instead of 2,740.
    expect(resolveSalesBucket(null, null, "Football keychain")).toBe("goodies");
    expect(resolveSalesBucket(null, null, "duck key")).toBe("goodies");
    expect(resolveSalesBucket(null, null, "Capy Tote Bag")).toBe("goodies");
    expect(resolveSalesBucket(null, null, "CAPY key chain mini")).toBe("goodies");
    expect(resolveSalesBucket(null, null, "Capy Sticker")).toBe("goodies");
  });

  it("does not let merch fallback steal drinks/tickets/snacks", () => {
    expect(resolveSalesBucket(null, null, "ANIMAL FOOD 100")).toBe("snack");
    expect(resolveSalesBucket(null, null, "AD CAPY SNACK")).toBe("snack");
    expect(resolveSalesBucket("cat-d", "Drink", "Cappuccino")).toBe("drinks");
    expect(resolveSalesBucket(null, null, "Adult")).toBe("other");
    expect(resolveSalesBucket(null, null, "B.Card Fee 3%")).toBe("surcharge");
  });

  it("buckets '3% Card' fee lines as surcharge in any category (Samui files them under Drinks)", () => {
    expect(resolveSalesBucket("cat-d", "Drinks", "3% Card")).toBe("surcharge");
    expect(resolveSalesBucket("cat-g", "Goodies", "3% Card")).toBe("surcharge");
    expect(resolveSalesBucket("cat-f", "Fee", "3% Card")).toBe("surcharge");
    expect(resolveSalesBucketForSamui("cat-d", "Drinks", "3% Card")).toBe("surcharge");
  });

  it("detects adult entries across shop naming variants (drinks-rate lab, Sept 2026)", () => {
    // Adultes — observed POS names per shop.
    expect(isAdultEntryItem("Adult", "cat-t", "Ticket")).toBe(true);
    expect(isAdultEntryItem("AA ADULT", "cat-t", "TICKETS")).toBe(true);
    expect(isAdultEntryItem("A.Adult", "cat-t", "Ticket")).toBe(true);
    expect(isAdultEntryItem("A ENTRY adult", "cat-d", "Drinks")).toBe(true);
    expect(isAdultEntryItem("Adult 20%", "cat-t", "Ticket")).toBe(true);
    // Enfants exclus.
    expect(isAdultEntryItem("Kid", "cat-t", "Ticket")).toBe(false);
    expect(isAdultEntryItem("A.Kid", "cat-t", "Ticket")).toBe(false);
    expect(isAdultEntryItem("AB CHILDREN", "cat-t", "TICKETS")).toBe(false);
    expect(isAdultEntryItem("A ENTRY child", "cat-d", "Drinks")).toBe(false);
    expect(isAdultEntryItem("Kid Free", "cat-t", "Ticket")).toBe(false);
    expect(isAdultEntryItem("Kid 20%", "cat-t", "Ticket")).toBe(false);
    // Pièges exclus : merch et ticket ambigu sans "adult".
    expect(isAdultEntryItem("Tshirt Adult", "cat-m", "Merch")).toBe(false);
    expect(isAdultEntryItem("Birthday party", "cat-t", "TICKETS")).toBe(false);
    expect(isAdultEntryItem("Latte", "cat-d", "Drink")).toBe(false);
  });
});

describe("lineBucketOverride — Karon fresh coconut (2026-11-30)", () => {
  // Karon — "Capybara Karon"
  const KARON_STORE = "eadac5fb-8772-4644-83cb-53fe0afbc000";
  const DAY = "2026-11-30";
  const TARGETS = ["1-4022", "1-4034", "1-4041", "1-4042", "1-4045", "1-4054"];
  // Free-price merch touches the team used for fresh coconuts @ 80 THB.
  const merchNames = ["Other Merch", "Tumbler & Mug"];

  function karonReceipt(overrides: Partial<LoyverseReceipt> = {}): LoyverseReceipt {
    return mkReceipt({
      store_id: KARON_STORE,
      receipt_date: "2026-11-30T03:22:23.000Z",
      created_at: "2026-11-30T03:22:23.000Z",
      line_items: [{ item_name: "Other Merch", total_money: 80, quantity: 1 }],
      ...overrides,
    });
  }

  it("reclassifies the free-price merch lines of the six targeted receipts as drinks", () => {
    const receipts: LoyverseReceipt[] = TARGETS.map((receipt_number, i) =>
      karonReceipt({
        receipt_number,
        line_items: [{ item_name: merchNames[i % 2], total_money: 80, quantity: 1 }],
      }),
    );
    const { proposed, challenges } = aggregateReceipts(receipts, DAY, KARON_STORE, new Map(), new Map());
    expect(proposed.sales_drinks_ttc).toBe(6 * 80);
    expect(proposed.sales_merchandise_ttc).toBe(0);
    expect(challenges.drinks_sold).toBe(6);
  });

  it("does not touch the same merch touches on other receipts the same day", () => {
    const receipts: LoyverseReceipt[] = [
      karonReceipt({ receipt_number: "1-4001", line_items: [{ item_name: "Other Merch", total_money: 80, quantity: 1 }] }),
      karonReceipt({ receipt_number: "1-4022" }), // targeted
    ];
    const { proposed, challenges } = aggregateReceipts(receipts, DAY, KARON_STORE, new Map(), new Map());
    expect(proposed.sales_merchandise_ttc).toBe(80);
    expect(proposed.sales_drinks_ttc).toBe(80);
    expect(challenges.drinks_sold).toBe(1);
  });

  it("does not touch the targeted receipts on another day or another store", () => {
    const otherDay = karonReceipt({ receipt_date: "2026-12-01T03:22:23.000Z", created_at: "2026-12-01T03:22:23.000Z" });
    const otherStore = karonReceipt({ store_id: "store-2" });
    expect(lineBucketOverride(otherDay, otherDay.line_items![0], KARON_STORE, "2026-12-01")).toBeNull();
    expect(lineBucketOverride(otherStore, otherStore.line_items![0], "store-2", DAY)).toBeNull();
    expect(lineBucketOverride(karonReceipt({ receipt_number: "1-4045" }), karonReceipt().line_items![0], KARON_STORE, DAY)).toBe("drinks");
  });

  it("requires both the receipt number and the item name guard", () => {
    // Right receipt, different (real merch) item → untouched.
    expect(lineBucketOverride({ receipt_number: "1-4022" }, { item_name: "Plush" }, KARON_STORE, DAY)).toBeNull();
    // Right item, wrong receipt number → untouched.
    expect(lineBucketOverride({ receipt_number: "1-4001" }, { item_name: "Tumbler & Mug" }, KARON_STORE, DAY)).toBeNull();
    // Name is matched case/space-insensitively.
    expect(lineBucketOverride({ receipt_number: "1-4045" }, { item_name: "  tumbler  & MUG " }, KARON_STORE, DAY)).toBe("drinks");
  });

  it("aggregates a real-shaped Karon receipt: entries unchanged, drinks + qty", () => {
    // 1-4054 as observed live: 2 adults, 2 snacks, 2 coconuts (Other Merch @ 160).
    const receipts: LoyverseReceipt[] = [
      karonReceipt({
        receipt_number: "1-4054",
        line_items: [
          { item_id: "item-adult", item_name: "Adult", total_money: 800, quantity: 2 },
          { item_id: "item-snack", item_name: "Snack 100", total_money: 200, quantity: 2 },
          { item_name: "Other Merch", total_money: 160, quantity: 2 },
        ],
      }),
    ];
    const map = new Map<string, string | null>([
      ["item-adult", "cat-ticket"],
      ["item-snack", "cat-snack"],
    ]);
    const cats = new Map<string, string>([
      ["cat-ticket", "Ticket"],
      ["cat-snack", "Snacks"],
    ]);
    const { proposed, challenges } = aggregateReceipts(receipts, DAY, KARON_STORE, map, cats);
    expect(proposed.sales_ticket_ttc).toBe(800);
    expect(proposed.sales_snack_ttc).toBe(200);
    expect(proposed.sales_drinks_ttc).toBe(160);
    expect(proposed.sales_merchandise_ttc).toBe(0);
    expect(challenges.tickets_sold).toBe(2);
    expect(challenges.drinks_sold).toBe(2);
  });
});

describe("dateRangeForDay", () => {
  it("returns Bangkok day as UTC range (Z)", () => {
    const range = dateRangeForDay("2026-08-23");
    // Bangkok 00:00+07 = UTC previous day 17:00Z
    expect(range.created_at_min).toBe("2026-08-22T17:00:00.000Z");
    expect(range.created_at_max).toBe("2026-08-23T16:59:59.999Z");
  });
});

describe("buildItemCategoryMap", () => {
  it("maps item.id -> category_id", () => {
    const map = buildItemCategoryMap([
      { id: "i1", item_name: "A", category_id: "c1" },
      { id: "i2", item_name: "B", category_id: null },
      { id: "i3", item_name: "C" },
    ]);
    expect(map.get("i1")).toBe("c1");
    expect(map.get("i2")).toBe(null);
    expect(map.get("i3")).toBe(null);
  });
});

describe("computeCoverage", () => {
  it("reports auto-fillable vs manual coverage", () => {
    const cov = computeCoverage();
    expect(cov.auto_fillable_count).toBe(9);
    expect(cov.total_trackable).toBeGreaterThan(cov.auto_fillable_count);
    expect(cov.percent).toBe(Math.round((9 / cov.total_trackable) * 100));
  });
});

describe("buildFieldDiffs", () => {
  it("computes deltas vs existing entry, null when no existing", () => {
    const diffs = buildFieldDiffs(
      { sales_drinks_ttc: 100, sales_ticket_ttc: 0, sales_snack_ttc: 0, sales_merchandise_ttc: 0, sales_card_surcharge: 0, vat_amount: 7, payment_cash: 50, payment_qr: 0, payment_credit_card: 0 },
      { sales_drinks_ttc: 90, vat_amount: 7, payment_cash: 50 },
    );
    const drinks = diffs.find((d) => d.field === "sales_drinks_ttc")!;
    expect(drinks.proposed).toBe(100);
    expect(drinks.existing).toBe(90);
    expect(drinks.delta).toBe(10);
    const snack = diffs.find((d) => d.field === "sales_snack_ttc")!;
    expect(snack.existing).toBe(null);
    expect(snack.delta).toBe(null);
  });
});
