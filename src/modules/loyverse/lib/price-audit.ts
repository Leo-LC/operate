/**
 * Agrégation du contrôle prix par shop (onglet "Price Check").
 *
 * Pure : la route stocke → audit (receipts-audit) → resumeShop ; l'UI n'a
 * qu'à comparer les compteurs. Les compteurs ne somment que les reçus
 * "contrôlés" (SALE avec au moins une entrée) — un reçu café seul n'entre
 * pas dans la comparaison boissons / options.
 */

import type { AuditedReceipt } from "./receipts-audit";

export interface ShopPriceSummary {
  account_key: string;
  label: string;
  /** Dernier upsert de reçus pour la date (ISO) — "dernière synchro". */
  stored_at: string | null;
  /** Tous les reçus stockés pour la date (SALE + REFUND + annulés). */
  receipt_count: number;
  /** SALE avec au moins une entrée — les seuls contrôlés. */
  checked: number;
  /** Contrôlés dont le contrôle prix échoue (!option_ok). */
  flagged: number;
  entries: number;
  drinks: number;
  /** Lignes ticket FULL PRICE / DISCOUNT / non reconnue (somme des contrôlés). */
  full: number;
  discount: number;
  unknown: number;
  /** Reçus audités (pour le drawer de tickets de l'UI). */
  receipts: AuditedReceipt[];
}

export function resumeShop(
  accountKey: string,
  label: string,
  receipts: AuditedReceipt[],
  storedAt: string | null,
): ShopPriceSummary {
  let checked = 0;
  let flagged = 0;
  let entries = 0;
  let drinks = 0;
  let full = 0;
  let discount = 0;
  let unknown = 0;
  for (const r of receipts) {
    if (r.type !== "SALE" || r.entries === 0) continue;
    checked++;
    if (!r.option_ok) flagged++;
    entries += r.entries;
    drinks += r.drinks;
    full += r.full;
    discount += r.discount;
    unknown += r.unknown_option;
  }
  return {
    account_key: accountKey,
    label,
    stored_at: storedAt,
    receipt_count: receipts.length,
    checked,
    flagged,
    entries,
    drinks,
    full,
    discount,
    unknown,
    receipts,
  };
}

export interface PriceAuditResponse {
  date: string;
  shops: ShopPriceSummary[];
}
