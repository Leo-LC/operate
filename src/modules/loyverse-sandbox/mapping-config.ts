import type { PaymentBucket, SalesBucket } from "./types";

/**
 * Map Loyverse category names (lowercase substring match) to accounting sales buckets.
 * Refine after probing GET /categories.
 */
export const CATEGORY_NAME_TO_BUCKET: Record<string, SalesBucket> = {
  drink: "drinks",
  coffee: "drinks",
  beverage: "drinks",
  // Fallback par NOM D'ARTICLE (quand la catégorie est absente du catalogue —
  // item nouveau/supprimé) : tout ce qui se boit compte pour le rapprochement
  // entrées(discount) ↔ boissons. Checked before snack/ticket keywords.
  smoothie: "drinks",
  frappe: "drinks",
  shake: "drinks",
  "ice cream": "drinks",
  icecream: "drinks",
  gelato: "drinks",
  juice: "drinks",
  lemonade: "drinks",
  soda: "drinks",
  coconut: "drinks",
  latte: "drinks",
  cappuccino: "drinks",
  americano: "drinks",
  espresso: "drinks",
  mocha: "drinks",
  matcha: "drinks",
  ticket: "ticket",
  entry: "ticket",
  admission: "ticket",
  snack: "snack",
  // Sept 2026 rename: "Snacks" → "Animal food" (category and/or item, per shop).
  // "food" below already covers "Animal food", these explicit variants cover
  // compact spellings (AnimalFood, animal-food, animal_food).
  "animal food": "snack",
  "animalfood": "snack",
  "animal-food": "snack",
  "animal_food": "snack",
  food: "snack",
  goodies: "goodies",
  merch: "goodies",
  merchandise: "goodies",
  souvenir: "goodies",
  capybara: "goodies",
  // Item-name fallback for merch sold without a Loyverse category (e.g. deleted
  // items resolve to category_id null). Checked after snack/ticket keywords, so
  // "AD CAPY SNACK" still resolves to snack. Short/generic words use a leading
  // space (" key" not "key") to avoid matching "monkey"/"turkey".
  capy: "goodies",
  keychain: "goodies",
  "key chain": "goodies",
  keyring: "goodies",
  " key": "goodies",
  tote: "goodies",
  bag: "goodies",
  magnet: "goodies",
  sticker: "goodies",
  postcard: "goodies",
  plush: "goodies",
  squishy: "goodies",
  tshirt: "goodies",
  "t-shirt": "goodies",
  tumbler: "goodies",
  mug: "goodies",
  "blind box": "goodies",
  "blind bag": "goodies",
  doll: "goodies",
};

/**
 * Map Loyverse category IDs (from GET /categories) to buckets.
 * Prefer this once you have stable IDs from the API Explorer.
 */
export const CATEGORY_ID_TO_BUCKET: Record<string, SalesBucket> = {
  // "category-uuid": "drinks",
};

/**
 * Line-level bucket overrides, applied AFTER resolveSalesBucket — a virtual
 * re-entry of specific receipt lines the POS could not express.
 *
 * Karon 2026-11-30: the team sold fresh coconuts (80 THB, a drink) but had no
 * POS touch for them, so they used the free-price touch in Merch ("Other
 * Merch" / "Tumbler & Mug" @ 80). Without the dedicated touch these lines
 * landed in the goodies bucket, understating drinks_sold and inflating merch
 * revenue. This reclassifies exactly those six receipts as drinks.
 *
 * Scope is deliberately strict: store + date + receipt number + item name.
 * Remove the entry once the Fresh Coconut touch exists on the Karon POS —
 * the override is inert for any other day, store or receipt.
 */
export interface LineBucketOverrideRule {
  store_id: string;
  /** Bangkok local date of the receipts (YYYY-MM-DD). */
  date: string;
  receipt_numbers: string[];
  /** Guard: normalized item names (normalizeItemName) allowed on those receipts. */
  item_names: string[];
  bucket: SalesBucket;
}

export const LINE_BUCKET_OVERRIDES: LineBucketOverrideRule[] = [
  {
    // Karon — "Capybara Karon"
    store_id: "eadac5fb-8772-4644-83cb-53fe0afbc000",
    date: "2026-11-30",
    receipt_numbers: ["1-4022", "1-4034", "1-4041", "1-4042", "1-4045", "1-4054"],
    item_names: ["other merch", "tumbler & mug"],
    bucket: "drinks",
  },
];

/**
 * Returns the override bucket for a receipt line, or null when no rule
 * matches. Checked before the category resolvers so an overridden line is
 * never double-classified.
 */
export function lineBucketOverride(
  receipt: { receipt_number?: string },
  line: { item_name?: string },
  storeId: string,
  date: string,
): SalesBucket | null {
  const receiptNumber = receipt.receipt_number ?? "";
  if (!receiptNumber) return null;
  const itemName = normalizeItemName(line.item_name);
  if (!itemName) return null;
  for (const rule of LINE_BUCKET_OVERRIDES) {
    if (rule.store_id !== storeId || rule.date !== date) continue;
    if (!rule.receipt_numbers.includes(receiptNumber)) continue;
    if (!rule.item_names.includes(itemName)) continue;
    return rule.bucket;
  }
  return null;
}

/**
 * Map Loyverse payment type names/types to accounting payment buckets.
 */
export const PAYMENT_TYPE_KEYWORDS: Record<PaymentBucket, string[]> = {
  cash: ["cash"],
  scan: ["scan", "qr", "promptpay", "transfer"],
  credit_card: ["card", "credit", "visa", "mastercard", "worldpay"],
  other: [],
};

/**
 * Payment types recreated during a POS/account swap get NEW ids — the old ids
 * no longer exist in the live /payment_types list, so name-based bucketing
 * fails ("other") and payment columns end up empty for every pre-swap day.
 * Buckets below were resolved by matching each id's shift amounts against the
 * receipt-based daily snapshots (payment_cash/scan/credit_card) — unanimous
 * on 43–110 shifts per id, one cash/scan/card triple per old POS.
 */
export const LEGACY_PAYMENT_TYPE_BUCKETS: Record<string, PaymentBucket> = {
  // phangan — old store 4d12e209… (replaced 2026-11-18)
  "1854f7dc-b7fc-4744-b1f7-2ac18b128b01": "cash",
  "a062576e-896b-4299-8756-14c7927b4981": "scan",
  "8356782f-c02c-4d46-a6c0-9fa929e8b3db": "credit_card",
  // samui — old store c5fdd307…
  "de56b5ea-a2b3-492f-981c-86d1e7c6a17c": "cash",
  "0659eac1-9e34-4c79-b888-216f1c06344a": "scan",
  "dee2b4db-bb84-48a2-9de7-9ae3693d0cbc": "credit_card",
  // silom — old store ff1994ea…
  "eefa48e7-5be8-407f-9345-19252fd2b64c": "cash",
  "2b32f876-62a9-4afb-9ca1-020438defb1b": "scan",
  "ed62ccbb-35a2-493e-9c09-9287f34505e2": "credit_card",
  // chiangmai — old store 9cec70ef…
  "5beb634a-064f-4238-a9d7-31ab59d17a9c": "cash",
  "f005b36c-52e9-42b3-94c7-cf2b566f8061": "scan",
  "6627fc93-6b28-45e1-b567-14bf179a072b": "credit_card",
  // pattaya — old store 5b36d7b8…
  "e913ea9d-e857-4c2e-a426-451d902063ed": "cash",
  "ebb1d2d2-087d-47e1-936e-96366c97b736": "scan",
  "6a18c702-e9b9-4f42-b596-27e648cba76a": "credit_card",
};

// Samui legacy-POS mapping — kept for historical receipts / drinks-rate lab.
// The legacy POS (store "Capybara Coffee Samui", retired Nov 2026) named items
// "A Snacks" → "Animal food" (Sept 2026) and miscategorized entries under
// Drinks. The new standardized POS (store "Samui", categories Ticket/Drink/
// Snacks/Merch/Fee) is handled by the category trust in
// resolveSalesBucketForSamui below.
export const SAMUI_SNACK_ITEM_NORMALIZED = "a snacks";
export const SAMUI_ENTRY_ITEM_NORMALIZED = new Set<string>(["a entry adult", "a entry child"]);

export function normalizeItemName(name: string | null | undefined): string {
  return (name ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

export function isSamuiSnackItem(itemName: string | null | undefined): boolean {
  const normalized = normalizeItemName(itemName);
  if (normalized === SAMUI_SNACK_ITEM_NORMALIZED) return true;
  if (normalized.includes("snack")) return true;
  // compact match: "animal food", "animal-food", "animal_food", "animalfood"
  return normalized.replace(/[^a-z0-9]/g, "").includes("animalfood");
}

export function isSamuiEntryItem(itemName: string | null | undefined): boolean {
  return SAMUI_ENTRY_ITEM_NORMALIZED.has(normalizeItemName(itemName));
}

/**
 * Adult entry detection for the drinks-rate lab (and future use).
 *
 * Ticket buckets mix adults + children ("Kid", "A.Kid", "AB CHILDREN",
 * "A ENTRY child"), and shops rename items freely ("Adult", "AA ADULT",
 * "A.Adult", "A ENTRY adult", "Adult 20%"). The invariant observed across
 * shops (Sept 2026) is that adult entries always contain "adult" in the
 * item name — so: entry-like item AND "adult" in the name.
 *
 * Guards:
 * - "A ENTRY adult" is exact-matched (Samui miscategorizes it under Drinks,
 *   so the ticket-bucket check alone would miss it).
 * - merch containing "adult" ("Tshirt Adult") is excluded via the merch-name
 *   guard + the ticket-bucket requirement.
 * - ticket-category items without "adult" ("Birthday party", all Kid/child
 *   variants) are NOT counted — negligible volume, ambiguous meaning.
 */
export function isAdultEntryItem(
  itemName: string | null | undefined,
  categoryId: string | null | undefined,
  categoryName: string | null | undefined,
): boolean {
  const normalized = normalizeItemName(itemName);
  if (!normalized.includes("adult")) return false;
  if (normalized === "a entry adult") return true;
  if (/tshirt|t-shirt|merch/.test(normalized)) return false;
  return resolveSalesBucket(categoryId, categoryName, itemName) === "ticket";
}

/**
 * Free child entries ("Kid Free" et variantes) : les seuls titres exemptés
 * de la règle « 1 drink par personne » — un enfant entré gratuitement n'a
 * pas à prendre de boisson. Les kids payants ("Kid", "A.Kid", "Kid 20%")
 * restent soumis à la règle comme les adultes.
 */
export function isFreeKidEntry(itemName: string | null | undefined): boolean {
  const normalized = normalizeItemName(itemName);
  return /(kid|child|enfant)/.test(normalized) && /(free|gratuit)/.test(normalized);
}

export function resolveSalesBucket(
  categoryId: string | null | undefined,
  categoryName: string | null | undefined,
  itemName: string | null | undefined,
): SalesBucket {
  if (categoryId && CATEGORY_ID_TO_BUCKET[categoryId]) {
    return CATEGORY_ID_TO_BUCKET[categoryId];
  }

  const haystack = `${categoryName ?? ""} ${itemName ?? ""}`.toLowerCase();
  // Card surcharge must be checked first — e.g. "Card Fee 3%" should not be bucketed as ticket/drinks.
  // "3% Card" (Samui files it under Drinks, others under Goodies/Fee) is the same fee, reversed wording.
  if (haystack.includes("surcharge") || haystack.includes("card fee") || haystack.includes("cardfee") || haystack.includes("fee 3%") || (haystack.includes("card") && haystack.includes("3%"))) {
    return "surcharge";
  }
  for (const [keyword, bucket] of Object.entries(CATEGORY_NAME_TO_BUCKET)) {
    if (haystack.includes(keyword)) return bucket;
  }
  return "other";
}

export function resolveSalesBucketForSamui(
  categoryId: string | null | undefined,
  categoryName: string | null | undefined,
  itemName: string | null | undefined,
): SalesBucket {
  const normalized = normalizeItemName(itemName);
  if (isSamuiSnackItem(itemName)) return "snack";
  if (SAMUI_ENTRY_ITEM_NORMALIZED.has(normalized)) return "ticket";
  // New Samui POS (Nov 2026) is standardized with the other shops: categories
  // "Ticket" and "Snacks" are reliable ("Adult"/"Kid" entries, "Animal Food").
  // The legacy POS never used these exact category names, so historical
  // receipts keep the legacy guard below.
  const cat = (categoryName ?? "").trim().toLowerCase();
  if (cat === "ticket") return "ticket";
  if (cat === "snack" || cat === "snacks") return "snack";
  const bucket = resolveSalesBucket(categoryId, categoryName, itemName);
  // For Samui, only the explicit items above count as snack/ticket; ignore category-based tickets/snacks
  if (bucket === "snack" || bucket === "ticket") return "other";
  return bucket;
}

export function resolvePaymentBucket(
  paymentType: string | null | undefined,
  paymentName: string | null | undefined,
): PaymentBucket {
  const haystack = `${paymentType ?? ""} ${paymentName ?? ""}`.toLowerCase();
  if (haystack.includes("cashrounding")) return "cash";
  for (const [bucket, keywords] of Object.entries(PAYMENT_TYPE_KEYWORDS) as [PaymentBucket, string[]][]) {
    if (bucket === "other") continue;
    if (keywords.some((kw) => haystack.includes(kw))) return bucket;
  }
  return "other";
}
