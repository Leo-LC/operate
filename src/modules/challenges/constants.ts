/** Shared challenge thresholds and bonus amounts — used by API, UI, and team copy. */

export const MERCH_TIERS = [
  { threshold: 0.09, bonus: 5000 },
  { threshold: 0.08, bonus: 3000 },
  { threshold: 0.07, bonus: 1500 },
] as const;

/** Merch bonus by tier index (0 = below all tiers). Index matches `merchTier` in overview-data. */
export const MERCH_BONUS_BY_TIER = [0, MERCH_TIERS[2].bonus, MERCH_TIERS[1].bonus, MERCH_TIERS[0].bonus] as const;

/**
 * Sales-target (CA) multiplier on the merch bonus — new rule from Nov 2026.
 * The tier bonus ("montant prévu") is scaled by how much of the sales target
 * the shop reached: < 50% → no bonus · 50–75% → half · ≥ 75% → full.
 */
export const MERCH_CA_TIERS = [
  { minRatio: 0.75, multiplier: 1 },
  { minRatio: 0.5, multiplier: 0.5 },
] as const;

/** First month ("YYYY-MM") the CA multiplier applies. Earlier months keep the old rule (full bonus). */
export const MERCH_CA_RULE_START_MONTH = "2026-11";

/** True when `month` is governed by the CA-multiplier rule (Nov 2026 onwards). */
export function merchCaRuleApplies(month?: string): boolean {
  return !!month && month >= MERCH_CA_RULE_START_MONTH;
}

/**
 * Multiplier applied to the merch tier bonus for `month`.
 * `revenueRatio` = actual CA / sales target (null = no target configured → not gated).
 */
export function merchCaMultiplier(revenueRatio: number | null, month: string | undefined): number {
  if (!month || month < MERCH_CA_RULE_START_MONTH) return 1;
  if (revenueRatio === null) return 1;
  for (const tier of MERCH_CA_TIERS) {
    if (revenueRatio >= tier.minRatio) return tier.multiplier;
  }
  return 0;
}

/**
 * Rules version: from Dec 2026 ("YYYY-MM") the running-costs challenge is
 * dropped and the snack bonus is paid in tiers, shaped like the merch tiers.
 * Earlier months keep the old rules (flat 1,250 ฿ snacks, running costs paid).
 */
export const CHALLENGES_RULE_START_MONTH = "2026-12";

/** True when `month` uses the Dec 2026 rules. Missing month → old rules. */
export function newRulesApply(month?: string): boolean {
  return !!month && month >= CHALLENGES_RULE_START_MONTH;
}

/** True when `month` still pays the running-costs challenge (before Dec 2026). */
export function runningCostsApply(month?: string): boolean {
  return !newRulesApply(month);
}

/** Snacks-per-visitor ratio a shop must clear — tier 1 (and the old flat pass mark). */
export const SNACKS_THRESHOLD = 0.45;
/** Old flat snack bonus, paid before Dec 2026. */
export const SNACKS_BONUS = 1250;

/**
 * Snack tiers from Dec 2026 — snacks sold per 100 visitors, like the merch tiers.
 * 45/100 → 1,000 ฿ · 55/100 → 1,750 ฿ · 65/100 → 2,500 ฿.
 */
export const SNACKS_TIERS = [
  { threshold: 0.65, bonus: 2500 },
  { threshold: 0.55, bonus: 1750 },
  { threshold: 0.45, bonus: 1000 },
] as const;

/** Snack bonus by tier index (0 = below all tiers). Index matches `snackTier` in overview-data. */
export const SNACK_BONUS_BY_TIER = [
  0,
  SNACKS_TIERS[2].bonus,
  SNACKS_TIERS[1].bonus,
  SNACKS_TIERS[0].bonus,
] as const;

/** Best snack bonus (tier 3) — the "up to" ceiling in team views from Dec 2026. */
export const SNACKS_MAX_BONUS = SNACKS_TIERS[0].bonus;

/** Snack tier from the snacks-per-visitor ratio (null → 0). Tier 1 = SNACKS_THRESHOLD. */
export function snackTierFor(ratio: number | null): 0 | 1 | 2 | 3 {
  if (ratio === null) return 0;
  if (ratio >= SNACKS_TIERS[0].threshold) return 3;
  if (ratio >= SNACKS_TIERS[1].threshold) return 2;
  if (ratio >= SNACKS_TIERS[2].threshold) return 1;
  return 0;
}

/** Next tier above `tier` (undefined at the max tier). */
export function nextSnackTier(tier: 0 | 1 | 2 | 3): { threshold: number; bonus: number } | undefined {
  if (tier >= 3) return undefined;
  return SNACKS_TIERS[2 - tier];
}

/**
 * Snack bonus for the ratio, before the sales-target gate
 * (flat 1,250 ฿ before Dec 2026, tier bonus from Dec 2026).
 */
export function snackPlannedBonusFor(ratio: number | null, month?: string): number {
  if (ratio === null) return 0;
  if (!newRulesApply(month)) return ratio >= SNACKS_THRESHOLD ? SNACKS_BONUS : 0;
  return SNACK_BONUS_BY_TIER[snackTierFor(ratio)];
}

export const PANIER_THRESHOLD = 190;
export const PANIER_BONUS = 1250;
/** Running costs — challenge dropped from Dec 2026 (kept for earlier months). */
export const OPEX_THRESHOLD_DEFAULT = 0.095;
export const OPEX_BONUS = 1250;
export const REVIEWS_VOLUME_THRESHOLD = 0.04;
export const REVIEWS_VOLUME_BONUS = 625;
export const REVIEWS_RATING_BONUS = 625;
export const REVIEWS_MIN_COUNT = 10;

/** Monthly net revenue (incl. VAT) a shop must reach to unlock gated challenges. */
export const REVENUE_THRESHOLDS: Record<string, number> = {
  samui: 1_200_000,
  ekkamai: 1_200_000,
  silom: 1_200_000,
  laguna: 1_200_000,
  pattaya: 900_000,
  "chiang mai": 900_000,
  karon: 1_000_000,
  phangan: 700_000,
};

export function normalizeLocationKey(title: string): string {
  return title.replace(/^Capybara Coffee\s*/i, "").trim().toLowerCase();
}

export function computeRatingTarget(currentRating: number): number {
  if (currentRating <= 0) return 0;
  return Math.min(4.5, Math.round((currentRating + 0.1) * 10) / 10);
}
