/**
 * Receipt-level audit for the "Entrées & Drinks" feature (owner-only) and the
 * "Price Check" tab (owner-only).
 *
 * Classifies each Loyverse receipt the same way the daily sync does (same
 * bucket resolvers), then flags suspicious ones:
 *  - legacy rule "1 drink per person" (`suspicious`/`excess`) — kept for the
 *    Entrées & Drinks drawer;
 *  - new price control (`option_ok`) — under the Dec 2026 POS architecture,
 *    every ticket line carries a price option ("FULL PRICE(no drink)" or
 *    "DISCOUNT(buy drink)"): a correct receipt has at least one drink per
 *    DISCOUNT line (extra drinks are a customer bonus, not an error), no
 *    drink on a FULL PRICE line (overcharge for the customer), and no ticket
 *    line without a recognized option. Free child entries ("Kid Free") are
 *    exempt.
 * Pure function, no I/O: the endpoints feed it the receipts (stored or live).
 */

import type { LoyverseReceipt } from "@/modules/loyverse-sandbox/types";
import {
  lineBucketOverride,
  resolveSalesBucket,
  resolveSalesBucketForSamui,
  isFreeKidEntry,
} from "@/modules/loyverse-sandbox/mapping-config";

export type TicketOption = "full" | "discount" | "unknown";

export interface AuditedLine {
  item_name: string;
  /** drinks | ticket | snack | goodies | surcharge | other */
  bucket: string;
  quantity: number;
  total: number;
  /** Ticket line exempt from the 1-drink-per-person rule ("Kid Free"). */
  exempt?: boolean;
  /** Variante POS brute sur une ligne ticket ("FULL PRICE(no drink)" / "DISCOUNT(buy drink)"). */
  option_label?: string;
  /** Option prix détectée (lignes ticket uniquement). */
  option?: TicketOption;
}

export interface AuditedReceipt {
  receipt_number: string;
  /** HH:mm in Bangkok time. */
  time: string;
  /** Instant ISO du reçu (receipt_date / created_at) — base du marquage « vu ». */
  receipt_date: string | null;
  type: "SALE" | "REFUND" | "CANCELLED";
  entries: number;
  drinks: number;
  /** Absolute receipt total (THB). */
  total: number;
  /** SALE receipt with drinks < entries. */
  suspicious: boolean;
  /** SALE receipt with drinks > entries (more drinks than people). */
  excess: boolean;
  /** Qty de lignes ticket (non exemptes) par option prix. */
  full: number;
  discount: number;
  /** Lignes ticket sans variante prix reconnue (ancien POS / option inconnue). */
  unknown_option: number;
  /**
   * Contrôle des nouveaux prix : chaque ligne DISCOUNT a au moins une boisson
   * (plus de boissons = bonus, OK), aucun ticket FULL avec une boisson, et
   * aucune ligne ticket sans option reconnue. Vrai aussi quand le reçu n'a
   * aucune entrée (café seul) ou n'est pas une SALE.
   */
  option_ok: boolean;
  /** Line items for the expandable detail in the audit drawer. */
  lines: AuditedLine[];
}

function bangkokTime(iso: string | undefined): string {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" });
}

/**
 * Option prix d'une ligne ticket, lue sur la variante POS.
 * Shops actuels : "FULL PRICE(no drink)" (pas de boisson) et
 * "DISCOUNT(buy drink)" (boisson achetée). Tout le reste (variante absente =
 * ancien POS, libellé inconnu) est "unknown" — et remonte au contrôle.
 */
export function resolveTicketOption(optionLabel: string | null | undefined): TicketOption {
  const n = (optionLabel ?? "").trim().toLowerCase();
  if (n.includes("discount")) return "discount";
  if (n.includes("full")) return "full";
  return "unknown";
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
  let full = 0;
  let discount = 0;
  let unknownOption = 0;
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
    const isTicket = bucket === "ticket";
    const exempt = isTicket && isFreeKidEntry(line.item_name);
    const option = isTicket ? resolveTicketOption(line.variant_name) : undefined;
    if (type === "SALE") {
      if (isTicket) {
        // "Kid Free" (et variantes) n'a pas à prendre de boisson : exclu du
        // compte d'entrées qui doit être couvert par les boissons — et donc
        // aussi du compteur d'options prix.
        if (!exempt) {
          entries += qty;
          if (option === "full") full += qty;
          else if (option === "discount") discount += qty;
          else unknownOption += qty;
        }
      } else if (bucket === "drinks") drinks += qty;
    }
    lines.push({
      item_name: line.item_name ?? "(sans nom)",
      bucket,
      quantity: qty,
      total: (line.total_money ?? 0) * mult,
      ...(exempt ? { exempt: true } : {}),
      ...(isTicket && line.variant_name ? { option_label: line.variant_name } : {}),
      ...(option ? { option } : {}),
    });
  }
  const roundedEntries = Math.round(entries);
  const roundedDrinks = Math.round(drinks);
  // Contrôle des nouveaux prix — seulement sur un SALE avec des entrées :
  //  - chaque ligne DISCOUNT a AU MOINS une boisson (drinks >= discount) :
  //    plus de boissons que de tickets discount = bonus client, pas une erreur ;
  //  - aucun ticket FULL PRICE accompagné d'une boisson (surcharge client) —
  //    en agrégé, "sans boisson" (entrées - boissons) doit égaler les lignes
  //    FULL : le surplus de boissons consomme ce compteur, donc dès qu'il y a
  //    à la fois du surplus et des lignes FULL, un ticket full a une boisson ;
  //  - aucune ligne ticket sans option reconnue.
  // Un reçu sans entrée (café seul) n'a rien à contrôler.
  const checked = type === "SALE" && roundedEntries > 0;
  const noDrink = Math.max(roundedEntries - roundedDrinks, 0);
  const option_ok = !checked || (roundedDrinks >= discount && noDrink === full && unknownOption === 0);
  return {
    receipt_number: receipt.receipt_number,
    time: bangkokTime(receipt.receipt_date ?? receipt.created_at),
    receipt_date: receipt.receipt_date ?? receipt.created_at ?? null,
    type,
    entries: roundedEntries,
    drinks: roundedDrinks,
    total: Math.abs(receipt.total_money ?? 0),
    // Règle historique "1 drink par personne" : conservée pour l'ancien
    // module Entrées & Drinks. Sous le nouveau POS (option FULL PRICE), un
    // groupe sans boisson est légitime — le contrôle fait foi : option_ok.
    suspicious: type === "SALE" && roundedDrinks < roundedEntries,
    // Plus de boissons que de personnes : OK aussi (consommation libre).
    excess: type === "SALE" && roundedDrinks > roundedEntries,
    full: Math.round(full),
    discount: Math.round(discount),
    unknown_option: Math.round(unknownOption),
    option_ok,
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
