import { describe, expect, it } from "vitest";
import { auditReceipts, resolveTicketOption } from "./receipts-audit";
import { isFreeKidEntry } from "@/modules/loyverse-sandbox/mapping-config";
import type { LoyverseReceipt } from "@/modules/loyverse-sandbox/types";

function mkReceipt(overrides: Partial<LoyverseReceipt> = {}): LoyverseReceipt {
  return {
    receipt_number: "R-001",
    receipt_type: "SALE",
    receipt_date: "2026-11-29T04:07:00.000Z", // 11:07 Bangkok
    created_at: "2026-11-29T04:07:00.000Z",
    store_id: "store-1",
    total_money: 500,
    total_tax: 0,
    surcharge: 0,
    cancelled_at: null,
    line_items: [],
    payments: [],
    ...overrides,
  };
}

const map = new Map<string, string | null>([
  ["item-drink", "cat-drinks"],
  ["item-ticket", "cat-ticket"],
]);
const cats = new Map<string, string>([
  ["cat-drinks", "Drinks"],
  ["cat-ticket", "Ticket"],
]);

describe("isFreeKidEntry", () => {
  it("matches only free child entries", () => {
    expect(isFreeKidEntry("Kid Free")).toBe(true);
    expect(isFreeKidEntry("FREE KID")).toBe(true);
    expect(isFreeKidEntry("Kid gratuit")).toBe(true);
    expect(isFreeKidEntry("Child Free")).toBe(true);
    expect(isFreeKidEntry("Kid")).toBe(false);
    expect(isFreeKidEntry("Kid 20%")).toBe(false);
    expect(isFreeKidEntry("A.Kid")).toBe(false);
    expect(isFreeKidEntry("AB CHILDREN")).toBe(false);
    expect(isFreeKidEntry("A ENTRY child")).toBe(false);
    expect(isFreeKidEntry("Adult")).toBe(false);
    expect(isFreeKidEntry("Free water")).toBe(false);
  });
});

describe("auditReceipts", () => {
  it("flags SALE receipts with fewer drinks than entries (1 drink per person)", () => {
    const receipts = [
      mkReceipt({
        receipt_number: "R-1",
        line_items: [
          { item_id: "item-ticket", quantity: 2 },
          { item_id: "item-drink", quantity: 1 },
        ],
      }),
      mkReceipt({
        receipt_number: "R-2",
        receipt_date: "2026-11-29T06:12:00.000Z",
        line_items: [
          { item_id: "item-ticket", quantity: 1 },
          { item_id: "item-drink", quantity: 3 },
        ],
      }),
    ];
    const [first, second] = auditReceipts(receipts, map, cats);
    expect(first.receipt_number).toBe("R-1");
    expect(first.entries).toBe(2);
    expect(first.drinks).toBe(1);
    expect(first.unknown_option).toBe(2); // tickets sans variante (ancien POS)
    expect(first.option_ok).toBe(false);
    expect(first.time).toBe("11:07");
    expect(second.entries).toBe(1);
    expect(second.option_ok).toBe(false); // sans variante, même avec bonus de boissons
  });

  it("keeps the line items for the expandable detail", () => {
    const receipts = [
      mkReceipt({
        receipt_number: "R-1",
        line_items: [
          { item_id: "item-ticket", item_name: "A ENTRY adult", quantity: 1, total_money: 400 },
          { item_id: "item-drink", item_name: "Latte", quantity: 2, total_money: 260 },
          { item_id: "item-x", item_name: "Football keychain", quantity: 1, total_money: 150 },
        ],
      }),
    ];
    const [audited] = auditReceipts(receipts, map, cats);
    expect(audited.lines).toHaveLength(3);
    expect(audited.lines[0]).toMatchObject({ item_name: "A ENTRY adult", bucket: "ticket", quantity: 1, total: 400 });
    expect(audited.lines[1]).toMatchObject({ item_name: "Latte", bucket: "drinks", quantity: 2, total: 260 });
    expect(audited.lines[2]!.bucket).toBe("goodies");
  });

  it("exempts free kid entries from the drink rule", () => {
    const receipts = [
      mkReceipt({
        receipt_number: "R-KIDS",
        line_items: [
          { item_id: "item-ticket", item_name: "Adult", variant_name: "DISCOUNT(buy drink)", quantity: 1, total_money: 400 },
          { item_id: "item-ticket", item_name: "Kid Free", quantity: 1, total_money: 0 },
          { item_id: "item-drink", item_name: "Latte", quantity: 1, total_money: 130 },
        ],
      }),
    ];
    const [audited] = auditReceipts(receipts, map, cats);
    expect(audited.entries).toBe(1); // Kid Free n'est pas compté
    expect(audited.drinks).toBe(1);
    expect(audited.unknown_option).toBe(0);
    expect(audited.option_ok).toBe(true);
    expect(audited.lines.find((l) => l.item_name === "Kid Free")?.exempt).toBe(true);
  });

  it("does not count refunds or cancelled receipts", () => {
    const receipts = [
      mkReceipt({ receipt_number: "R-REF", receipt_type: "REFUND", line_items: [{ item_id: "item-drink", quantity: 5 }] }),
      mkReceipt({ receipt_number: "R-CANC", cancelled_at: "2026-11-29T05:00:00.000Z", line_items: [{ item_id: "item-drink", quantity: 5 }] }),
    ];
    const audited = auditReceipts(receipts, map, cats);
    const refund = audited.find((r) => r.receipt_number === "R-REF")!;
    const cancelled = audited.find((r) => r.receipt_number === "R-CANC")!;
    expect(refund.type).toBe("REFUND");
    expect(refund.option_ok).toBe(true);
    expect(refund.drinks).toBe(0);
    expect(cancelled.type).toBe("CANCELLED");
    expect(cancelled.option_ok).toBe(true);
  });

  it("sorts by time ascending", () => {
    const receipts = [
      mkReceipt({ receipt_number: "LATE", receipt_date: "2026-11-29T09:00:00.000Z" }),
      mkReceipt({ receipt_number: "EARLY", receipt_date: "2026-11-28T22:00:00.000Z" }),
    ];
    const audited = auditReceipts(receipts, map, cats);
    expect(audited[0]!.receipt_number).toBe("EARLY");
    expect(audited[1]!.receipt_number).toBe("LATE");
  });
});

describe("resolveTicketOption", () => {
  it("reads the POS price option from the variant label", () => {
    expect(resolveTicketOption("FULL PRICE(no drink)")).toBe("full");
    expect(resolveTicketOption("DISCOUNT(buy drink)")).toBe("discount");
    expect(resolveTicketOption(" full price ")).toBe("full");
    expect(resolveTicketOption(null)).toBe("unknown");
    expect(resolveTicketOption(undefined)).toBe("unknown");
    expect(resolveTicketOption("")).toBe("unknown");
    expect(resolveTicketOption("Watermelon")).toBe("unknown");
  });
});

describe("auditReceipts — contrôle prix FULL / DISCOUNT", () => {
  const FULL = "FULL PRICE(no drink)";
  const DISCOUNT = "DISCOUNT(buy drink)";

  it("accepts a discount ticket with its drink", () => {
    const [audited] = auditReceipts(
      [
        mkReceipt({
          line_items: [
            { item_id: "item-ticket", item_name: "Adult", variant_name: DISCOUNT, quantity: 2, total_money: 800 },
            { item_id: "item-drink", item_name: "Latte", quantity: 2, total_money: 260 },
          ],
        }),
      ],
      map,
      cats,
    );
    expect(audited).toMatchObject({ entries: 2, drinks: 2, discount: 2, full: 0, unknown_option: 0, option_ok: true });
    expect(audited!.lines[0]).toMatchObject({ option: "discount", option_label: DISCOUNT });
  });

  it("accepts full-price tickets with no drink (correct under the new POS)", () => {
    const [audited] = auditReceipts(
      [
        mkReceipt({
          line_items: [
            { item_id: "item-ticket", item_name: "Adult", variant_name: FULL, quantity: 2, total_money: 1000 },
          ],
        }),
      ],
      map,
      cats,
    );
    expect(audited).toMatchObject({ entries: 2, drinks: 0, full: 2, discount: 0, option_ok: true });
  });

  it("accepts a mixed receipt: 1 full + 1 discount + 1 drink", () => {
    const [audited] = auditReceipts(
      [
        mkReceipt({
          line_items: [
            { item_id: "item-ticket", item_name: "Adult", variant_name: FULL, quantity: 1, total_money: 500 },
            { item_id: "item-ticket", item_name: "Kid", variant_name: DISCOUNT, quantity: 1, total_money: 200 },
            { item_id: "item-drink", item_name: "Latte", quantity: 1, total_money: 130 },
          ],
        }),
      ],
      map,
      cats,
    );
    expect(audited).toMatchObject({ entries: 2, drinks: 1, full: 1, discount: 1, option_ok: true });
  });

  it("flags a drink sold on a full-price ticket (discount not applied)", () => {
    const [audited] = auditReceipts(
      [
        mkReceipt({
          line_items: [
            { item_id: "item-ticket", item_name: "Adult", variant_name: FULL, quantity: 2, total_money: 1000 },
            { item_id: "item-drink", item_name: "Latte", quantity: 1, total_money: 130 },
          ],
        }),
      ],
      map,
      cats,
    );
    expect(audited).toMatchObject({ entries: 2, drinks: 1, full: 2, discount: 0, option_ok: false });
  });

  it("accepts more drinks than discount tickets (customer bonus)", () => {
    const [audited] = auditReceipts(
      [
        mkReceipt({
          line_items: [
            { item_id: "item-ticket", item_name: "Adult", variant_name: DISCOUNT, quantity: 2, total_money: 800 },
            { item_id: "item-drink", item_name: "Latte", quantity: 2, total_money: 260 },
            { item_id: "item-drink", item_name: "Water", quantity: 1, total_money: 40 },
          ],
        }),
      ],
      map,
      cats,
    );
    expect(audited).toMatchObject({ entries: 2, drinks: 3, discount: 2, full: 0, option_ok: true });
  });

  it("flags an extra drink when a full-price ticket is present (full with drink)", () => {
    const [audited] = auditReceipts(
      [
        mkReceipt({
          line_items: [
            { item_id: "item-ticket", item_name: "Adult", variant_name: FULL, quantity: 1, total_money: 500 },
            { item_id: "item-ticket", item_name: "Kid", variant_name: DISCOUNT, quantity: 1, total_money: 200 },
            { item_id: "item-drink", item_name: "Latte", quantity: 2, total_money: 260 },
          ],
        }),
      ],
      map,
      cats,
    );
    expect(audited).toMatchObject({ entries: 2, drinks: 2, discount: 1, full: 1, option_ok: false });
  });

  it("flags ticket lines without a recognized option (old POS)", () => {
    const [audited] = auditReceipts(
      [
        mkReceipt({
          line_items: [{ item_id: "item-ticket", item_name: "Adult", quantity: 1, total_money: 500 }],
        }),
      ],
      map,
      cats,
    );
    expect(audited).toMatchObject({ entries: 1, unknown_option: 1, option_ok: false });
  });

  it("does not check receipts without entries (coffee only)", () => {
    const [audited] = auditReceipts(
      [
        mkReceipt({
          line_items: [{ item_id: "item-drink", item_name: "Latte", quantity: 1, total_money: 130 }],
        }),
      ],
      map,
      cats,
    );
    expect(audited).toMatchObject({ entries: 0, drinks: 1, option_ok: true });
  });

  it("exempts Kid Free from the option counters", () => {
    const [audited] = auditReceipts(
      [
        mkReceipt({
          line_items: [
            { item_id: "item-ticket", item_name: "Adult", variant_name: DISCOUNT, quantity: 1, total_money: 400 },
            { item_id: "item-ticket", item_name: "Kid Free", quantity: 1, total_money: 0 },
            { item_id: "item-drink", item_name: "Latte", quantity: 1, total_money: 130 },
          ],
        }),
      ],
      map,
      cats,
    );
    expect(audited).toMatchObject({ entries: 1, drinks: 1, discount: 1, unknown_option: 0, option_ok: true });
    expect(audited!.lines.find((l) => l.item_name === "Kid Free")).toMatchObject({ exempt: true });
  });

  it("never checks refunds and cancelled receipts", () => {
    const audited = auditReceipts(
      [
        mkReceipt({
          receipt_type: "REFUND",
          line_items: [
            { item_id: "item-ticket", item_name: "Adult", variant_name: FULL, quantity: 1, total_money: -500 },
          ],
        }),
        mkReceipt({
          cancelled_at: "2026-11-29T05:00:00.000Z",
          line_items: [
            { item_id: "item-ticket", item_name: "Adult", variant_name: DISCOUNT, quantity: 1, total_money: 400 },
          ],
        }),
      ],
      map,
      cats,
    );
    for (const r of audited) {
      expect(r.option_ok).toBe(true);
      expect(r.full).toBe(0);
      expect(r.discount).toBe(0);
    }
  });
});
