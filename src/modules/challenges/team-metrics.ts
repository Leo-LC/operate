import type { LucideIcon } from "lucide-react";
import {
  Coffee,
  Leaf,
  Shirt,
  Cookie,
  Star,
  StarHalf,
} from "lucide-react";
import type { LocationOverview } from "@/modules/challenges/overview-data";
import {
  MERCH_TIERS,
  SNACKS_THRESHOLD,
  SNACKS_BONUS,
  SNACKS_MAX_BONUS,
  PANIER_THRESHOLD,
  PANIER_BONUS,
  OPEX_THRESHOLD_DEFAULT,
  OPEX_BONUS,
  REVIEWS_VOLUME_THRESHOLD,
  REVIEWS_VOLUME_BONUS,
  REVIEWS_RATING_BONUS,
  REVIEWS_MIN_COUNT,
  nextSnackTier,
  runningCostsApply,
  newRulesApply,
} from "./constants";

function fmt(n: number, decimals = 0): string {
  return n.toLocaleString("en-GB", { maximumFractionDigits: decimals, minimumFractionDigits: decimals });
}

export interface TeamMetricRow {
  id: string;
  letter: string;
  label: string;
  subtitle: string;
  icon: LucideIcon;
  current: string;
  currentPasses: boolean | null;
  target: string;
  gapPrimary: string;
  gapSecondary?: string;
  gapPasses: boolean | null;
  adviceTip: string;
  achievedTip: string;
}

/** A metric row before its letter is assigned (letters are positional: A, B, C…). */
type MetricDraft = Omit<TeamMetricRow, "letter">;

const ADVICE_TIPS = {
  merch: [
    "Keep merch visible and eye-catching at the counter.",
    "Point out merch to every customer — a quick mention goes a long way.",
    "Make the merch display impossible to miss near the till.",
  ],
  snacks: [
    "Suggest a snack to every customer — it's the best way to interact with the capybaras!",
    "Remind guests that snacks are the best way to get up close and take cool pictures.",
    "Display photos of happy customers feeding snacks to capybaras near the counter.",
  ],
  spend: [
    "Average spend follows drinks, snacks, and merch — nail those three and the rest takes care of itself.",
    "Every drink, snack, and merch sale adds up — focus on those and average spend will follow.",
    "Push drinks, snacks, and merch with every visit — average spend will climb naturally.",
  ],
  opex: [
    "Review stock orders and reduce waste to keep costs under control.",
    "Check what's selling before reordering — less waste means lower costs.",
    "Keep an eye on inventory so nothing goes to waste.",
  ],
  reviews: [
    "Ask as many customers as you can to leave a Google review — make it quick and easy for them.",
    "Make the review process fast and simple, and ask every happy customer before they leave.",
    "A quick, easy review for every customer makes a big difference — don't let anyone slip through!",
  ],
  rating: [
    "Focus on consistency — every great experience helps lift the average.",
    "Small touches every shift add up to better reviews over time.",
    "Make every visit memorable — consistency is what lifts the rating.",
  ],
} as const;

type AdviceContext = { locationId: string; month?: string };

function hashSeed(input: string): number {
  let h = 0;
  for (let i = 0; i < input.length; i++) {
    h = (Math.imul(31, h) + input.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

function pickAdviceTip(tips: readonly string[], metricId: string, ctx: AdviceContext): string {
  const seed = hashSeed(`${ctx.locationId}:${metricId}:${ctx.month ?? ""}`);
  return tips[seed % tips.length];
}

const ACHIEVED_TIPS = {
  merch: "Great job! Merch target achieved.",
  snacks: "Great job! Animal Food target achieved.",
  spend: "Great job! Spend target achieved.",
  opex: "Great job! Costs are under control.",
  reviews: "Great job! Review target achieved.",
  rating: "Great job! Rating target achieved.",
} as const;

function buildMerchMetric(loc: LocationOverview, ctx: AdviceContext): MetricDraft {
  const { ratio, tier, caMultiplier } = loc.merchandising;
  const sales = loc.salesNetIncVat;
  const goodies = loc.salesGoodiesNet;
  const passes = tier > 0 ? true : ratio !== null ? false : null;
  const targetPct = 7;

  let current = "—";
  let gapPrimary = "—";
  let gapSecondary: string | undefined;
  let gapPasses: boolean | null = null;

  if (ratio !== null) {
    current = `${(ratio * 100).toFixed(1)}%`;
    if (passes === true) {
      gapPrimary = "Target achieved";
      gapPasses = true;
      // CA multiplier note (Nov 2026 rule) — the merch bonus scales with the sales target.
      const pctTarget = loc.revenue.ratio !== null ? Math.round(loc.revenue.ratio * 100) : null;
      if (caMultiplier === 0) {
        gapSecondary = pctTarget !== null
          ? `Bonus locked — CA at ${pctTarget}% of the sales target (< 50%)`
          : "Bonus locked — CA below 50% of the sales target";
      } else if (caMultiplier === 0.5) {
        gapSecondary = pctTarget !== null
          ? `Bonus halved — CA at ${pctTarget}% of the sales target (50–75%)`
          : "Bonus halved — CA at 50–75% of the sales target";
      }
    } else if (sales !== null && sales > 0) {
      const ptsGap = targetPct - ratio * 100;
      const merchNeeded = Math.ceil(sales * MERCH_TIERS[2].threshold - (goodies ?? 0));
      gapPrimary = `+${ptsGap.toFixed(1)} pts`;
      gapSecondary = `About ฿${fmt(Math.max(0, merchNeeded), 0)} more merch sales needed`;
      gapPasses = false;
    }
  }

  return {
    id: "merch",
    label: "Merchandise sales",
    subtitle: "% of sales from merchandise",
    icon: Shirt,
    current,
    currentPasses: passes,
    target: `${targetPct}%`,
    gapPrimary,
    gapSecondary,
    gapPasses,
    adviceTip: pickAdviceTip(ADVICE_TIPS.merch, "merch", ctx),
    achievedTip: ACHIEVED_TIPS.merch,
  };
}

function buildSnacksMetric(loc: LocationOverview, ctx: AdviceContext): MetricDraft {
  const { entryCount, snacksSold } = loc;
  const passes = loc.snacks.passes;
  const targetPer100 = Math.round(SNACKS_THRESHOLD * 100);

  let current = "—";
  let gapPrimary = "—";
  let gapSecondary: string | undefined;
  let gapPasses: boolean | null = null;

  if (entryCount !== null && entryCount > 0 && snacksSold !== null) {
    const per100 = Math.round((snacksSold / entryCount) * 100);
    current = `${per100}/100`;
    if (passes === true) {
      gapPrimary = "Target achieved";
      gapPasses = true;
      // From Dec 2026 the bonus is paid in tiers — show the next palier.
      if (newRulesApply(ctx.month)) {
        const next = nextSnackTier(loc.snacks.tier);
        gapSecondary = next
          ? `฿${fmt(loc.snacks.plannedBonus, 0)} · next ${Math.round(next.threshold * 100)}/100 → ฿${fmt(next.bonus, 0)}`
          : `฿${fmt(SNACKS_MAX_BONUS, 0)} · max tier reached`;
      }
    } else {
      const targetSnacks = Math.ceil(entryCount * SNACKS_THRESHOLD);
      const short = targetSnacks - snacksSold;
      gapPrimary = `${fmt(short, 0)} more animal food`;
      gapSecondary = newRulesApply(ctx.month)
        ? `Tier 1 at ${targetPer100}/100 → ฿1,000`
        : `Target: ${targetPer100} per 100 visits`;
      gapPasses = false;
    }
  } else if (entryCount === null || entryCount <= 0) {
    gapSecondary = "Visitor count needed";
  }

  return {
    id: "snacks",
    label: "Animal Food",
    subtitle: "Animal food per 100 visits",
    icon: Cookie,
    current,
    currentPasses: passes,
    target: `${targetPer100}/100`,
    gapPrimary,
    gapSecondary,
    gapPasses,
    adviceTip: pickAdviceTip(ADVICE_TIPS.snacks, "snacks", ctx),
    achievedTip: ACHIEVED_TIPS.snacks,
  };
}

function buildSpendMetric(loc: LocationOverview, ctx: AdviceContext): MetricDraft {
  const avg = loc.panierMoyen.value;
  const passes = loc.panierMoyen.passes;
  const { entryCount, salesNetIncVat, salesTicketNet } = loc;

  let current = "—";
  let gapPrimary = "—";
  let gapSecondary: string | undefined;
  let gapPasses: boolean | null = null;

  if (avg !== null) {
    current = `฿${fmt(avg, 0)}`;
    if (passes === true) {
      gapPrimary = "Target achieved";
      gapPasses = true;
    } else {
      const perVisitorGap = PANIER_THRESHOLD - avg;
      gapPrimary = `฿${fmt(Math.ceil(perVisitorGap), 0)} more per visitor`;
      if (entryCount !== null && entryCount > 0 && salesNetIncVat !== null) {
        const productRevenue = salesNetIncVat - (salesTicketNet ?? 0);
        const targetRevenue = entryCount * PANIER_THRESHOLD;
        if (productRevenue < targetRevenue) {
          gapSecondary = `About ฿${fmt(targetRevenue - productRevenue, 0)} more product revenue needed`;
        }
      }
      gapPasses = false;
    }
  }

  return {
    id: "spend",
    label: "Average spend per visitor",
    subtitle: "Product revenue per visitor (excl. tickets)",
    icon: Coffee,
    current,
    currentPasses: passes,
    target: `฿${PANIER_THRESHOLD}`,
    gapPrimary,
    gapSecondary,
    gapPasses,
    adviceTip: pickAdviceTip(ADVICE_TIPS.spend, "spend", ctx),
    achievedTip: ACHIEVED_TIPS.spend,
  };
}

function buildOpexMetric(loc: LocationOverview, ctx: AdviceContext): MetricDraft {
  const ratio = loc.opex.ratio;
  const passes = loc.opex.passes;
  const { opexSum, salesNetIncVat } = loc;
  const targetPct = OPEX_THRESHOLD_DEFAULT * 100;

  let current = "—";
  let gapPrimary = "—";
  let gapSecondary: string | undefined;
  let gapPasses: boolean | null = null;

  if (ratio !== null) {
    current = `${(ratio * 100).toFixed(1)}%`;
    if (passes === true) {
      gapPrimary = "Target achieved";
      gapPasses = true;
    } else if (salesNetIncVat !== null && opexSum !== null) {
      const maxSpend = Math.floor(salesNetIncVat * OPEX_THRESHOLD_DEFAULT);
      const over = opexSum - maxSpend;
      const ptsOver = ratio * 100 - targetPct;
      gapPrimary = `+${ptsOver.toFixed(1)} pts over`;
      gapSecondary = `About ฿${fmt(over, 0)} over budget`;
      gapPasses = false;
    }
  }

  return {
    id: "opex",
    label: "Running costs",
    subtitle: "Stock costs as % of sales",
    icon: Leaf,
    current,
    currentPasses: passes,
    target: `< ${targetPct}%`,
    gapPrimary,
    gapSecondary,
    gapPasses,
    adviceTip: pickAdviceTip(ADVICE_TIPS.opex, "opex", ctx),
    achievedTip: ACHIEVED_TIPS.opex,
  };
}

function buildReviewVolumeMetric(loc: LocationOverview, ctx: AdviceContext): MetricDraft {
  const { entryCount } = loc;
  const { count } = loc.reviews;
  const passes = loc.reviews.volumePass;
  const targetPer100 = Math.round(REVIEWS_VOLUME_THRESHOLD * 100);

  let current = "—";
  let gapPrimary = "—";
  let gapSecondary: string | undefined;
  let gapPasses: boolean | null = null;

  if (entryCount !== null && entryCount > 0) {
    const per100 = ((count / entryCount) * 100).toFixed(1);
    current = `${per100}/100`;
    if (passes === true) {
      gapPrimary = "Target achieved";
      gapPasses = true;
    } else {
      const targetReviews = Math.ceil(entryCount * REVIEWS_VOLUME_THRESHOLD);
      gapPrimary = `${fmt(targetReviews - count, 0)} more reviews`;
      gapSecondary = `Target: ${targetPer100} per 100 visitors`;
      gapPasses = false;
    }
  } else {
    current = `${fmt(count, 0)} reviews`;
    gapSecondary = "Visitor count needed";
  }

  return {
    id: "reviews",
    label: "Google reviews",
    subtitle: "New reviews per 100 visitors",
    icon: Star,
    current,
    currentPasses: passes,
    target: `${targetPer100}/100`,
    gapPrimary,
    gapSecondary,
    gapPasses,
    adviceTip: pickAdviceTip(ADVICE_TIPS.reviews, "reviews", ctx),
    achievedTip: ACHIEVED_TIPS.reviews,
  };
}

function buildReviewRatingMetric(loc: LocationOverview, ctx: AdviceContext): MetricDraft {
  const { count, avgRating, currentRating, ratingTarget } = loc.reviews;
  const passes = loc.reviews.ratingPass;

  let current = "—";
  let target = "—";
  let gapPrimary = "—";
  let gapSecondary: string | undefined;
  let gapPasses: boolean | null = null;

  if (count > 0) {
    current = `${avgRating.toFixed(1)}★`;
  }

  if (currentRating > 0 && ratingTarget > 0) {
    target = `${ratingTarget.toFixed(1)}★`;
  } else {
    target = "Google +0.1★";
  }

  if (count < REVIEWS_MIN_COUNT) {
    gapPrimary = `${REVIEWS_MIN_COUNT - count} more reviews needed`;
    gapSecondary = `Min ${REVIEWS_MIN_COUNT} reviews this month`;
    gapPasses = false;
  } else if (passes === true) {
    gapPrimary = "Target achieved";
    gapPasses = true;
  } else if (count > 0 && ratingTarget > 0) {
    const gap = ratingTarget - avgRating;
    gapPrimary = `${gap.toFixed(1)}★ below target`;
    gapSecondary = currentRating > 0 ? `Google baseline: ${currentRating.toFixed(1)}★` : undefined;
    gapPasses = false;
  }

  return {
    id: "rating",
    label: "Review rating",
    subtitle: "Average rating this month",
    icon: StarHalf,
    current,
    currentPasses: passes,
    target,
    gapPrimary,
    gapSecondary,
    gapPasses,
    adviceTip: pickAdviceTip(ADVICE_TIPS.rating, "rating", ctx),
    achievedTip: ACHIEVED_TIPS.rating,
  };
}

/** Letters are positional — the running-costs row (old months) shifts the later ones. */
const METRIC_LETTERS = ["A", "B", "C", "D", "E", "F"] as const;

export function buildTeamMetrics(loc: LocationOverview, month?: string): TeamMetricRow[] {
  const ctx: AdviceContext = { locationId: loc.locationId, month };
  const drafts: MetricDraft[] = [
    buildMerchMetric(loc, ctx),
    buildSnacksMetric(loc, ctx),
    buildSpendMetric(loc, ctx),
  ];
  // Running costs only exist before Dec 2026.
  if (runningCostsApply(month)) drafts.push(buildOpexMetric(loc, ctx));
  drafts.push(buildReviewVolumeMetric(loc, ctx), buildReviewRatingMetric(loc, ctx));
  return drafts.map((d, i) => ({ ...d, letter: METRIC_LETTERS[i] }));
}

/** Per-challenge row state for the team table / team PDF (same order as buildTeamMetrics). */
export interface TeamRowState {
  passes: boolean | null;
  /** Bonus held back until the sales target (or merch CA multiplier) clears. */
  locked: boolean;
  earned: number;
  waiting: number;
  /** Ceiling shown as "up to ฿X" when not earned. */
  max: number;
  /** Bonus the tier would pay without the gate — earned < planned = halved. */
  planned: number;
}

export function buildTeamRowStates(loc: LocationOverview, month?: string): TeamRowState[] {
  const revenueLocked = loc.revenue.threshold !== null && loc.revenue.unlocked === false;

  const merchPass = loc.merchandising.tier > 0 ? true : loc.merchandising.ratio !== null ? false : null;
  // Merch bonus is scaled by the sales target (Nov 2026+): 0× → held, ½× → paid at half.
  const merchLocked = merchPass === true && loc.merchandising.caMultiplier === 0;

  const snacksMax = newRulesApply(month) ? SNACKS_MAX_BONUS : SNACKS_BONUS;

  const states: TeamRowState[] = [
    {
      passes: merchPass,
      locked: merchLocked,
      earned: loc.merchandising.bonus,
      waiting: merchLocked ? loc.merchandising.plannedBonus : 0,
      max: MERCH_TIERS[0].bonus,
      planned: loc.merchandising.plannedBonus,
    },
    {
      passes: loc.snacks.passes,
      locked: revenueLocked,
      earned: loc.snacks.bonus,
      waiting: loc.snacks.passes === true && revenueLocked ? loc.snacks.plannedBonus : 0,
      max: snacksMax,
      planned: loc.snacks.plannedBonus,
    },
    {
      passes: loc.panierMoyen.passes,
      locked: revenueLocked,
      earned: loc.panierMoyen.bonus,
      waiting: loc.panierMoyen.passes === true && revenueLocked ? PANIER_BONUS : 0,
      max: PANIER_BONUS,
      planned: PANIER_BONUS,
    },
  ];
  if (runningCostsApply(month)) {
    states.push({
      passes: loc.opex.passes,
      locked: revenueLocked,
      earned: loc.opex.bonus,
      waiting: loc.opex.passes === true && revenueLocked ? OPEX_BONUS : 0,
      max: OPEX_BONUS,
      planned: OPEX_BONUS,
    });
  }
  states.push(
    {
      passes: loc.reviews.volumePass,
      locked: revenueLocked,
      earned: loc.reviews.volumeBonus,
      waiting: loc.reviews.volumePass === true && revenueLocked ? REVIEWS_VOLUME_BONUS : 0,
      max: REVIEWS_VOLUME_BONUS,
      planned: REVIEWS_VOLUME_BONUS,
    },
    {
      passes: loc.reviews.ratingPass,
      locked: revenueLocked,
      earned: loc.reviews.ratingBonus,
      waiting: loc.reviews.ratingPass === true && revenueLocked ? REVIEWS_RATING_BONUS : 0,
      max: REVIEWS_RATING_BONUS,
      planned: REVIEWS_RATING_BONUS,
    },
  );
  return states;
}

export function shortLocationName(title: string): string {
  return title.replace(/^Capybara Coffee\s*/i, "").trim() || title;
}
