/**
 * Receipt-level audit for the "Entrées & Drinks" feature (owner-only).
 *
 * Classifies each Loyverse receipt the same way the daily sync does (same
 * bucket resolvers), then flags suspicious ones: a ticket (SALE) with fewer
 * drinks than owed entries — the "1 drink per person" rule (drinks >=
 * entries), where free child entries ("Kid Free") are exempt.
 * Pure function, no I/O: the endpoint feeds it the receipts it fetched.
 */

import type { LoyverseReceipt } from "@/modules/loyverse-sandbox/types";
import {
  lineBucketOverride,
  resolveSalesBucket,
  resolveSalesBucketForSamui,
  isFreeKidEntry,
} from "@/modules/loyverse-sandbox/mapping-config";

export interface AuditedLine {
  item_name: string;
  /** drinks | ticket | snack | goodies | surcharge | other */
  bucket: string;
  quantity: number;
  total: number;
  /** Ticket line exempt from the 1-drink-per-person rule ("Kid Free"). */
  exempt?: boolean;
}

export interface AuditedReceipt {
  receipt_number: string;
  /** HH:mm in Bangkok time. */
  time: string;
  type: "SALE" | "REFUND" | "CANCELLED";
  entries: number;
  drinks: number;
  /** Absolute receipt total (THB). */
  total: number;
  /** SALE receipt with drinks < entries. */
  suspicious: boolean;
  /** SALE receipt with drinks > entries (more drinks than people). */
  excess: boolean;
  /** Line items for the expandable detail in the audit drawer. */
  lines: AuditedLine[];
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
  const mult = type === "SALE" ? 1 : receipt.receipt_type === "REFUND" ? -1 : 1;
  let entries = 0;
  let drinks = 0;
  const lines: AuditedLine[] = [];
  for (const line of receipt.line_items ?? []) {
    const categoryId = line.item_id ? itemCategoryMap.get(line.item_id) ?? null : null;
    const categoryName = categoryId ? categoryNames.get(categoryId) ?? null : null;
    // Line-level overrides first (virtual re-entry of mis-typed POS lines),
    // then the standard resolvers.
    const localDate = (receipt.receipt_date ?? receipt.created_at ?? "").slice(0, 10);
    const bucket =
      lineBucketOverride(receipt, line, receipt.store_id ?? "", localDate) ??
      (opts?.isSamui
        ? resolveSalesBucketForSamui(categoryId, categoryName, line.item_name ?? null)
        : resolveSalesBucket(categoryId, categoryName, line.item_name ?? null));
    const qty = line.quantity ?? 0;
    if (type === "SALE") {
      if (bucket === "ticket") {
        // "Kid Free" (et variantes) n'a pas à prendre de boisson : exclu du
        // compte d'entrées qui doit être couvert par les boissons.
        if (!isFreeKidEntry(line.item_name)) entries += qty;
      } else if (bucket === "drinks") drinks += qty;
    }
    lines.push({
      item_name: line.item_name ?? "(sans nom)",
      bucket,
      quantity: qty,
      total: (line.total_money ?? 0) * mult,
      ...(bucket === "ticket" && isFreeKidEntry(line.item_name) ? { exempt: true } : {}),
    });
  }
  return {
    receipt_number: receipt.receipt_number,
    time: bangkokTime(receipt.receipt_date ?? receipt.created_at),
    type,
    entries: Math.round(entries),
    drinks: Math.round(drinks),
    total: Math.abs(receipt.total_money ?? 0),
    // Règle "1 drink par personne" : un ticket avec des entrées doit avoir
    // au moins autant de boissons. drinks < entries = entrée sans boisson.
    suspicious: type === "SALE" && drinks < entries,
    // Plus de boissons que de personnes : OK aussi (consommation libre).
    excess: type === "SALE" && drinks > entries,
    lines,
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
