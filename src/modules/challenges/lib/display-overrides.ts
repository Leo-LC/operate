import {
  MERCH_TIERS,
  MERCH_BONUS_BY_TIER,
  merchCaMultiplier,
  merchCaRuleApplies,
  SNACKS_THRESHOLD,
  PANIER_THRESHOLD,
  PANIER_BONUS,
  OPEX_THRESHOLD_DEFAULT,
  OPEX_BONUS,
  REVIEWS_VOLUME_THRESHOLD,
  REVIEWS_VOLUME_BONUS,
  REVIEWS_RATING_BONUS,
  REVIEWS_MIN_COUNT,
  snackTierFor,
  snackPlannedBonusFor,
  runningCostsApply,
} from "@/modules/challenges/constants";
import type { LocationOverview } from "@/modules/challenges/overview-data";

/**
 * Display-only overrides for challenge cards / printed PDFs.
 *
 * End-of-month print adjustments: the owner can tweak the FINAL displayed
 * numbers without touching any source of truth (Loyverse snapshots,
 * daily_entries, challenge_counters, reviews). Revert = delete the override.
 *
 * Values are stored raw in `LocationOverview` semantics:
 * - *_ratio as decimals (0.07 = 7%), panier_value / sales_amount in ฿,
 *   review_rating_avg in ★.
 */
export const DISPLAY_OVERRIDE_KEYS = [
  "sales_amount",
  "merch_ratio",
  "snacks_ratio",
  "panier_value",
  "opex_ratio",
  "review_volume_ratio",
  "review_rating_avg",
] as const;

export type DisplayOverrideKey = (typeof DISPLAY_OVERRIDE_KEYS)[number];

export interface DisplayOverrideRow {
  location_id: string;
  metric_key: DisplayOverrideKey;
  display_value: number;
}

export type DisplayOverrideInput = Partial<Record<DisplayOverrideKey, number>>;

export interface AdjustedMetric {
  real: number | null;
  display: number;
}

export interface AppliedDisplayOverrides {
  /** Location with display values patched in (statuses + bonuses recomputed). */
  loc: LocationOverview;
  /** Per-metric real vs display values — drives the "Adjusted" badge + revert. */
  adjusted: Partial<Record<DisplayOverrideKey, AdjustedMetric>>;
  hasOverride: boolean;
}

function merchTierFor(ratio: number | null): 0 | 1 | 2 | 3 {
  if (ratio === null) return 0;
  if (ratio >= MERCH_TIERS[0].threshold) return 3;
  if (ratio >= MERCH_TIERS[1].threshold) return 2;
  if (ratio >= MERCH_TIERS[2].threshold) return 1;
  return 0;
}

export function isDisplayOverrideKey(key: string): key is DisplayOverrideKey {
  return (DISPLAY_OVERRIDE_KEYS as readonly string[]).includes(key);
}

/**
 * Pure overlay: returns a COPY of `source` with display values applied and
 * every derived status/bonus recomputed with the same thresholds as
 * `overview-data.ts`. `source` is never mutated.
 *
 * `month` ("YYYY-MM") drives the rules that vary by month — the merch CA
 * multiplier (Nov 2026+) and the Dec 2026 rules (tiered snacks, no running
 * costs) — so pass the displayed month to match overview-data.ts. Omitted →
 * old rules.
 */
export function applyDisplayOverrides(
  source: LocationOverview,
  overrides: DisplayOverrideInput,
  month?: string,
): AppliedDisplayOverrides {
  const adjusted: Partial<Record<DisplayOverrideKey, AdjustedMetric>> = {};
  const hasAny = DISPLAY_OVERRIDE_KEYS.some((k) => overrides[k] !== undefined);
  if (!hasAny) return { loc: source, adjusted, hasOverride: false };

  // Deep-ish copy of the mutable branches (enough for display patching).
  const loc: LocationOverview = {
    ...source,
    revenue: { ...source.revenue },
    merchandising: { ...source.merchandising },
    snacks: { ...source.snacks },
    panierMoyen: { ...source.panierMoyen },
    opex: { ...source.opex },
    reviews: { ...source.reviews },
  };

  const record = (key: DisplayOverrideKey, real: number | null, display: number) => {
    adjusted[key] = { real, display };
  };

  // 1. Sales first — gating (revenueLocked) depends on it.
  const salesOverride = overrides.sales_amount;
  if (salesOverride !== undefined) {
    record("sales_amount", loc.salesNetIncVat, salesOverride);
    loc.salesNetIncVat = salesOverride;
    loc.revenue.amount = salesOverride;
  }
  const threshold = loc.revenue.threshold;
  const revenueUnlocked =
    threshold === null
      ? true
      : loc.revenue.amount !== null && loc.revenue.amount >= threshold;
  loc.revenue.unlocked = threshold === null ? null : revenueUnlocked;
  loc.revenue.ratio =
    threshold !== null ? (loc.revenue.amount ?? 0) / threshold : null;
  const revenueLocked = threshold !== null && !revenueUnlocked;

  // 2. Merch % — scaled by the sales target (CA multiplier) from Nov 2026.
  const merchOverride = overrides.merch_ratio;
  if (merchOverride !== undefined) {
    record("merch_ratio", loc.merchandising.ratio, merchOverride);
    loc.merchandising.ratio = merchOverride;
  }
  const merchTier = merchTierFor(loc.merchandising.ratio);
  loc.merchandising.tier = merchTier;
  const merchPlannedBonus = MERCH_BONUS_BY_TIER[merchTier];
  loc.merchandising.plannedBonus = merchPlannedBonus;
  loc.merchandising.caMultiplier = merchCaMultiplier(loc.revenue.ratio, month);
  loc.merchandising.caScaled = merchCaRuleApplies(month);
  loc.merchandising.bonus = Math.round(merchPlannedBonus * loc.merchandising.caMultiplier);

  // 3. Animal food — tier bonus from Dec 2026 (SNACKS_TIERS), flat before.
  const snacksOverride = overrides.snacks_ratio;
  if (snacksOverride !== undefined) {
    record("snacks_ratio", loc.snacks.ratio, snacksOverride);
    loc.snacks.ratio = snacksOverride;
  }
  loc.snacks.tier = snackTierFor(loc.snacks.ratio);
  loc.snacks.passes =
    loc.snacks.ratio !== null ? loc.snacks.ratio >= SNACKS_THRESHOLD : null;
  loc.snacks.plannedBonus = snackPlannedBonusFor(loc.snacks.ratio, month);
  loc.snacks.bonus =
    loc.snacks.passes === true && !revenueLocked ? loc.snacks.plannedBonus : 0;

  // 4. Spend per visit.
  const panierOverride = overrides.panier_value;
  if (panierOverride !== undefined) {
    record("panier_value", loc.panierMoyen.value, panierOverride);
    loc.panierMoyen.value = panierOverride;
  }
  loc.panierMoyen.passes =
    loc.panierMoyen.value !== null ? loc.panierMoyen.value >= PANIER_THRESHOLD : null;
  loc.panierMoyen.bonus =
    loc.panierMoyen.passes === true && !revenueLocked ? PANIER_BONUS : 0;

  // 5. Running costs — challenge dropped from Dec 2026 (status not applicable,
  // bonus always 0; a leftover opex_ratio override only patches the ratio).
  const opexOverride = overrides.opex_ratio;
  if (opexOverride !== undefined) {
    record("opex_ratio", loc.opex.ratio, opexOverride);
    loc.opex.ratio = opexOverride;
  }
  loc.opex.passes =
    runningCostsApply(month) && loc.opex.ratio !== null
      ? loc.opex.ratio < OPEX_THRESHOLD_DEFAULT
      : null;
  loc.opex.bonus = loc.opex.passes === true && !revenueLocked ? OPEX_BONUS : 0;

  // 6. Review volume.
  const volOverride = overrides.review_volume_ratio;
  if (volOverride !== undefined) {
    record("review_volume_ratio", loc.reviews.volumeRatio, volOverride);
    loc.reviews.volumeRatio = volOverride;
  }
  loc.reviews.volumePass =
    loc.reviews.volumeRatio !== null
      ? loc.reviews.volumeRatio >= REVIEWS_VOLUME_THRESHOLD
      : null;
  loc.reviews.volumeBonus =
    loc.reviews.volumePass === true && !revenueLocked ? REVIEWS_VOLUME_BONUS : 0;

  // 7. Review rating.
  const ratingOverride = overrides.review_rating_avg;
  if (ratingOverride !== undefined) {
    record("review_rating_avg", loc.reviews.avgRating, ratingOverride);
    loc.reviews.avgRating = ratingOverride;
  }
  const revCount = loc.reviews.count;
  const currentRating = loc.reviews.currentRating;
  const ratingTarget = loc.reviews.ratingTarget;
  loc.reviews.ratingPass =
    revCount >= REVIEWS_MIN_COUNT && currentRating > 0 && ratingTarget > 0
      ? loc.reviews.avgRating >= ratingTarget
      : null;
  loc.reviews.ratingBonus =
    loc.reviews.ratingPass === true && !revenueLocked ? REVIEWS_RATING_BONUS : 0;

  loc.totalBonus =
    loc.merchandising.bonus +
    loc.snacks.bonus +
    loc.panierMoyen.bonus +
    loc.opex.bonus +
    loc.reviews.volumeBonus +
    loc.reviews.ratingBonus;

  return { loc, adjusted, hasOverride: true };
}
