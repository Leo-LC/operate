/**
 * Règle « accounting sheet à jour » — fonction pure, testée.
 *
 * Contexte : les sheets comptables sont remplis à J+1 le matin. La journée en
 * cours n'est donc jamais attendue — l'horizon de fraîcheur est la veille.
 *
 * Une ligne daily_entries créée par le write-back Loyverse ne contient que
 * ventes/paiements/TVA : les champs comptables (dépenses, RH, coffre) y restent
 * à 0. Une saisie humaine se prouve donc par au moins un champ comptable non
 * nul — jamais par les seules ventes, sinon la fraîcheur serait toujours verte
 * pendant que les dépenses manquent (l'anomalie exacte que l'on veut montrer).
 *
 * Les provisions saisies à des dates futures (ex. salaires en cash projetés)
 * ne prouvent pas que le sheet est à jour : on ignore toute ligne au-delà de
 * l'horizon.
 */

/** Champs comptables (jamais auto-remplis par Loyverse) dont la présence prouve une saisie. */
export const REAL_ENTRY_FIELDS = [
  "exp_staff_meals_cash",
  "exp_fnb_cash",
  "exp_merchandise_cash",
  "exp_animal_care_cash",
  "exp_supplies_maintenance_cash",
  "exp_boss_fees_cash",
  "exp_other_cash",
  "exp_bank_expenses",
  "exp_makro_bank",
  "exp_other_bank",
  "hr_salary_cash",
  "hr_salary_bank",
  "hr_challenge_cash",
  "hr_challenge_bank",
  "hr_service_charge_cash",
  "hr_service_charge_bank",
  "hr_advance_cash",
  "hr_advance_bank",
  "cash_deposits",
  "cash_safe",
] as const;

export type FreshnessRow = {
  location_id: string;
  entry_date: string;
  updated_at?: string | null;
} & Partial<Record<(typeof REAL_ENTRY_FIELDS)[number], number | string | null>>;

/** Somme des |valeurs| des champs comptables d'une ligne — 0 = ligne sans saisie (type write-back). */
export function realEntryAmount(row: FreshnessRow): number {
  return REAL_ENTRY_FIELDS.reduce((sum, key) => sum + Math.abs(Number(row[key] ?? 0)), 0);
}

export interface ShopRealEntry {
  /** Dernier jour ≤ horizon avec une vraie saisie comptable (null si aucune dans la fenêtre). */
  lastRealDate: string | null;
  /** Horodatage de la dernière modification d'une vraie saisie (max des updated_at, null si absent). */
  lastUpdatedAt: string | null;
  /** cash_safe du dernier jour saisi (null si aucune saisie — 0 est une valeur légitime). */
  cashSafe: number | null;
  /** Date de la valeur de coffre (== lastRealDate quand non null). */
  cashSafeDate: string | null;
}

/**
 * Dernière vraie saisie et dernier coffre connu par boutique.
 *
 * @param rows     lignes daily_entries d'une fenêtre glissante se terminant à l'horizon
 * @param horizon  la veille — les lignes au-delà (journée en cours, provisions futures) sont ignorées
 */
export function lastRealEntryByShop(rows: FreshnessRow[], horizon: string): Map<string, ShopRealEntry> {
  const latest = new Map<string, { date: string; cashSafe: number | null; updatedAt: string | null }>();
  for (const row of rows) {
    if (row.entry_date > horizon) continue;
    if (realEntryAmount(row) <= 0) continue;
    const updatedAt = typeof row.updated_at === "string" && row.updated_at ? row.updated_at : null;
    const current = latest.get(row.location_id);
    if (!current) {
      latest.set(row.location_id, { date: row.entry_date, cashSafe: safeOf(row), updatedAt });
    } else {
      // La valeur de coffre vient de la dernière JOURNÉE saisie…
      if (row.entry_date > current.date) {
        current.date = row.entry_date;
        current.cashSafe = safeOf(row);
      }
      // …mais l'horodatage de mise à jour est le plus récent de toutes les vraies saisies.
      if (updatedAt && (!current.updatedAt || updatedAt > current.updatedAt)) {
        current.updatedAt = updatedAt;
      }
    }
  }
  return new Map(
    Array.from(latest.entries()).map(([locationId, v]) => [
      locationId,
      { lastRealDate: v.date, lastUpdatedAt: v.updatedAt, cashSafe: v.cashSafe, cashSafeDate: v.date },
    ]),
  );
}

function safeOf(row: FreshnessRow): number | null {
  const safe = Number(row.cash_safe ?? 0);
  return Number.isFinite(safe) ? safe : null;
}

/**
 * Une boutique est « à jour » si sa dernière saisie réelle est exactement la
 * veille (l'horizon). Les sheets étant remplis à J+1, plus récent est impossible
 * et plus ancien = retard.
 */
export function isShopUpToDate(lastRealDate: string | null, horizon: string): boolean {
  return lastRealDate === horizon;
}
