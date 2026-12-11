/** Plain-language display labels shared by the Overview UI and PDF export. */

export const CHALLENGE_LABELS = {
  salesTarget: "Sales target",
  salesTargetReached: "Sales target reached",
  productsPct: "Merchandise",
  snacks: "Animal Food",
  spendPerVisit: "Spend per visit",
  runningCostsPct: "Running costs %",
  reviewCount: "Review count",
  reviewRating: "Review rating",
  visitorCounts: "Visitor counts",
  lockedTooltip: "Unlocks once sales target is reached",
  lockedUntilSalesTarget: "Locked",
  gatedBadge: "Needs sales target",
  salesTargetTbd: "To be defined",
} as const;

/** Friendlier labels shown in Team view. */
export const TEAM_CHALLENGE_LABELS = {
  salesTarget: "Monthly sales",
  salesTargetReached: "Sales target reached",
  productsPct: "Merch & goodies",
  snacks: "Animal Food",
  spendPerVisit: "Spend per visitor",
  runningCostsPct: "Stock costs",
  reviewCount: "Google reviews",
  reviewRating: "Review rating",
  visitorCounts: "Visitor counts",
} as const;

import { newRulesApply } from "./constants";

export interface LegendItem {
  label: string;
  max: string;
  tiers: string;
}

/**
 * PDF legend — month-aware: running costs disappear and the snack tiers show
 * from Dec 2026 (see CHALLENGES_RULE_START_MONTH in constants.ts).
 */
export function legendItemsFor(month: string, teamMode = false): LegendItem[] {
  const salesTarget: LegendItem = teamMode
    ? { label: TEAM_CHALLENGE_LABELS.salesTarget, max: "unlocks bonuses", tiers: "1.2M / 0.9M / 0.7M ฿" }
    : { label: CHALLENGE_LABELS.salesTarget, max: "must hit to unlock bonuses", tiers: "1.2M / 0.9M / 0.7M ฿" };
  const merch: LegendItem = teamMode
    ? { label: TEAM_CHALLENGE_LABELS.productsPct, max: "up to 5 000 ฿ × sales target", tiers: "7% · 8% · 9% of sales · CA ≥ 75%: full · 50–75%: half · < 50%: none" }
    : { label: CHALLENGE_LABELS.productsPct, max: "up to 5 000 ฿ × sales target", tiers: "7% → 1 500 · 8% → 3 000 · 9% → 5 000 · CA ≥ 75%: full · 50–75%: half · < 50%: none" };
  const snacks: LegendItem = newRulesApply(month)
    ? teamMode
      ? { label: TEAM_CHALLENGE_LABELS.snacks, max: "up to 2 500 ฿", tiers: "45/100 → 1 000 · 55 → 1 750 · 65 → 2 500 ฿" }
      : { label: CHALLENGE_LABELS.snacks, max: "up to 2 500 ฿", tiers: "45 → 1 000 · 55 → 1 750 · 65 → 2 500 ฿ per 100 visitors" }
    : teamMode
      ? { label: TEAM_CHALLENGE_LABELS.snacks, max: "1 250 ฿", tiers: "~1 animal food / 2 visitors" }
      : { label: CHALLENGE_LABELS.snacks, max: "1 250 ฿", tiers: "≥ 0.45" };
  const spend: LegendItem = teamMode
    ? { label: TEAM_CHALLENGE_LABELS.spendPerVisit, max: "1 250 ฿", tiers: "190 ฿ / visitor" }
    : { label: CHALLENGE_LABELS.spendPerVisit, max: "1 250 ฿", tiers: "≥ 190 ฿" };
  const runningCosts: LegendItem = teamMode
    ? { label: TEAM_CHALLENGE_LABELS.runningCostsPct, max: "1 250 ฿", tiers: "under 9.5% of sales" }
    : { label: CHALLENGE_LABELS.runningCostsPct, max: "1 250 ฿", tiers: "< 9.5%" };
  const reviewCount: LegendItem = teamMode
    ? { label: TEAM_CHALLENGE_LABELS.reviewCount, max: "625 ฿", tiers: "4 reviews / 100 visitors" }
    : { label: CHALLENGE_LABELS.reviewCount, max: "625 ฿", tiers: "≥ 4%" };
  const reviewRating: LegendItem = teamMode
    ? { label: TEAM_CHALLENGE_LABELS.reviewRating, max: "625 ฿", tiers: "+0.1★ vs Google · min 10/mo" }
    : { label: CHALLENGE_LABELS.reviewRating, max: "625 ฿", tiers: "+0.1 stars vs Google" };

  const items = [salesTarget, merch, snacks, spend];
  // Running costs only exist before Dec 2026.
  if (!newRulesApply(month)) items.push(runningCosts);
  items.push(reviewCount, reviewRating);
  return items;
}

export const VIEW_MODE_LABELS = {
  internal: "Internal",
  team: "Team",
} as const;

export const SPOTLIGHT_LABELS = {
  shopSpotlight: "Featured shop",
  shopSpotlightSubtitle: "Strong all-round execution this month",
  targetsMet: "targets hit",
  scoreLabel: "Monthly score",
  metricGridTitle: "How they did",
  tipsTitle: "Ideas to try",
  metricRecognition: "Shout-outs this month",
  metricRecognitionSubtitle: "Standout results in each area",
  monthInProgress: "Month still in progress — numbers update as the month goes on.",
  footerNote: "Every shop is different. Take the habits, adapt them to your team.",
  insufficientData: "Not enough data for a featured shop yet.",
  dataPending: "Waiting for data",
  noPriorMonth: "No comparison yet",
  alsoStrong: "Also notable",
  statusPass: "Hit",
  statusMiss: "Missed",
  statusPending: "Pending",
  saveAsPdf: "Save as PDF",
  recognitions: {
    revenue: "Sales",
    merch: "Merch",
    snacks: "Animal Food",
    reviews: "Reviews",
    spend: "Avg. spend",
    completion: "Most targets hit",
    improved: "Most improved",
  },
  recognitionHints: {
    revenue: "Highest sales vs target",
    merch: "Best merch share of sales",
    snacks: "Best animal food sales per visit",
    reviews: "Best review results",
    spend: "Highest spend per visitor",
    completion: "Most challenge targets met",
    improved: "Biggest step forward vs last month",
  },
} as const;
