/**
 * Receipt-level audit for the "Entrées & Drinks" feature (owner-only).
 *
 * Classifies each Loyverse receipt the same way the daily sync does (same
 * bucket resolvers), then flags suspicious ones: a ticket (SALE) with fewer
 * entries than drinks — the signature of a forgotten/mis-scanned entry line.
 * Pure function, no I/O: the endpoint feeds it the receipts it fetched.
 */

import type { LoyverseReceipt } from "@/modules/loyverse-sandbox/types";
import {
  resolveSalesBucket,
  resolveSalesBucketForSamui,
} from "@/modules/loyverse-sandbox/mapping-config";

export interface AuditedReceipt {
  receipt_number: string;
  /** HH:mm in Bangkok time. */
  time: string;
  type: "SALE" | "REFUND" | "CANCELLED";
  entries: number;
  drinks: number;
  /** Absolute receipt total (THB). */
  total: number;
  /** SALE receipt with entries < drinks. */
  suspicious: boolean;
}

function bangkokTime(iso: string | undefined): string {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" });
}

export function auditReceipt(
  receipt: LoyverseReceipt,
  itemCategoryMap: Map<string, string | null>,
  categoryNames: Map<string, string>,
  opts?: { isSamui?: boolean },
): AuditedReceipt {
  const type: AuditedReceipt["type"] = receipt.cancelled_at
    ? "CANCELLED"
    : receipt.receipt_type === "REFUND"
      ? "REFUND"
      : "SALE";
  let entries = 0;
  let drinks = 0;
  if (type === "SALE") {
    for (const line of receipt.line_items ?? []) {
      const categoryId = line.item_id ? itemCategoryMap.get(line.item_id) ?? null : null;
      const categoryName = categoryId ? categoryNames.get(categoryId) ?? null : null;
      const bucket = opts?.isSamui
        ? resolveSalesBucketForSamui(categoryId, categoryName, line.item_name ?? null)
        : resolveSalesBucket(categoryId, categoryName, line.item_name ?? null);
      const qty = line.quantity ?? 0;
      if (bucket === "ticket") entries += qty;
      else if (bucket === "drinks") drinks += qty;
    }
  }
  return {
    receipt_number: receipt.receipt_number,
    time: bangkokTime(receipt.receipt_date ?? receipt.created_at),
    type,
    entries: Math.round(entries),
    drinks: Math.round(drinks),
    total: Math.abs(receipt.total_money ?? 0),
    suspicious: type === "SALE" && entries < drinks,
  };
}

export function auditReceipts(
  receipts: LoyverseReceipt[],
  itemCategoryMap: Map<string, string | null>,
  categoryNames: Map<string, string>,
  opts?: { isSamui?: boolean },
): AuditedReceipt[] {
  return receipts
    .map((r) => auditReceipt(r, itemCategoryMap, categoryNames, opts))
    .sort((a, b) => a.time.localeCompare(b.time) || a.receipt_number.localeCompare(b.receipt_number));
}
