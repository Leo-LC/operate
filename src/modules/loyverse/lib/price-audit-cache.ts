/**
 * Cache mémoire du contrôle prix (GET /api/loyverse/price-audit).
 *
 * La réponse d'une date ne change que quand une sync réécrit les reçus de
 * cette date : on garde la dernière réponse par date et la sync invalide la
 * date concernée. Les cards s'affichent instantanément au re-visit, la
 * première consultation reste fraîche. TTL de sécurité pour un process
 * long-lived (les reçus d'aujourd'hui évoluent toute la journée).
 */

import type { PriceAuditResponse } from "./price-audit";

const TTL_MS = 5 * 60 * 1000;

const cache = new Map<string, { at: number; payload: PriceAuditResponse }>();

export function getCachedPriceAudit(date: string): PriceAuditResponse | null {
  const entry = cache.get(date);
  if (!entry) return null;
  if (Date.now() - entry.at > TTL_MS) {
    cache.delete(date);
    return null;
  }
  return entry.payload;
}

export function setCachedPriceAudit(date: string, payload: PriceAuditResponse): void {
  cache.set(date, { at: Date.now(), payload });
}

/** Appelé par la sync : les reçus de la date viennent d'être réécrits. */
export function invalidatePriceAuditCache(date?: string): void {
  if (date) cache.delete(date);
  else cache.clear();
}
