import { getSupabaseServerClient } from "@/lib/supabase-server";
import { DEFAULT_ORG_ID, REVIEWS_ONLY_LOCATION_IDS } from "@/lib/constants";
import { loadRevenueThresholdOverrides } from "@/modules/challenges/settings";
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
  snackTierFor,
  snackPlannedBonusFor,
  runningCostsApply,
  REVIEWS_VOLUME_THRESHOLD,
  REVIEWS_VOLUME_BONUS,
  REVIEWS_RATING_BONUS,
  REVIEWS_MIN_COUNT,
  REVENUE_THRESHOLDS,
  normalizeLocationKey,
  computeRatingTarget,
} from "@/modules/challenges/constants";
import {
  buildGbpToUuidMap,
  reviewJoinKey,
  selectGbpRatings,
  selectReviewsCache,
} from "@/modules/challenges/lib/review-location";

export interface LocationOverview {
  locationId: string;
  locationTitle: string;

  salesNetIncVat: number | null;
  salesGoodiesNet: number | null;
  salesTicketNet: number | null;
  opexSum: number | null;

  entryCount: number | null;
  snacksSold: number | null;

  revenue: {
    amount: number | null;
    threshold: number | null;
    unlocked: boolean | null;
    ratio: number | null;
  };
  merchandising: {
    ratio: number | null;
    tier: 0 | 1 | 2 | 3;
    /** Tier bonus before the CA multiplier ("montant prévu"). */
    plannedBonus: number;
    /** CA-achievement multiplier: 0 | 0.5 | 1 (always 1 before Nov 2026). */
    caMultiplier: number;
    /** True when the month is governed by the CA-multiplier rule (Nov 2026+). */
    caScaled: boolean;
    /** Paid bonus = plannedBonus × caMultiplier. */
    bonus: number;
  };
  snacks: {
    /** 0 = below all tiers, 1 = 45/100, 2 = 55/100, 3 = 65/100 (tier bonus from Dec 2026). */
    tier: 0 | 1 | 2 | 3;
    ratio: number | null;
    passes: boolean | null;
    /** Tier bonus before the sales-target gate (flat 1,250 ฿ before Dec 2026). */
    plannedBonus: number;
    /** Paid bonus = plannedBonus, held until the sales target is cleared. */
    bonus: number;
  };
  panierMoyen: {
    value: number | null;
    passes: boolean | null;
    bonus: number;
  };
  opex: {
    ratio: number | null;
    passes: boolean | null;
    threshold: number;
    bonus: number;
  };
  reviews: {
    count: number;
    avgRating: number;
    currentRating: number;
    totalReviewCount: number;
    ratingTarget: number;
    volumeRatio: number | null;
    volumePass: boolean | null;
    ratingPass: boolean | null;
    volumeBonus: number;
    ratingBonus: number;
  };

  totalBonus: number;
}

export async function getChallengesOverview(month: string): Promise<LocationOverview[]> {
  const [year, monthNum] = month.split("-").map(Number);
  const rangeStart = new Date(year, monthNum - 1, 1).toISOString();
  const rangeEnd = new Date(year, monthNum, 1).toISOString();
  // [start, end) in plain YYYY-MM-DD — monthNum === 12 must roll the year over to YYYY+1-01-01.
  const rangeStartDate = `${year}-${String(monthNum).padStart(2, "0")}-01`;
  const nextYear = monthNum === 12 ? year + 1 : year;
  const nextMonthNum = monthNum === 12 ? 1 : monthNum + 1;
  const rangeEndDate = `${nextYear}-${String(nextMonthNum).padStart(2, "0")}-01`;

  const supabase = getSupabaseServerClient();

  const [accountingResult, entriesResult, locationsResult, thresholdOverrides, ratingsRows, reviewsRows] = await Promise.all([
    supabase
      .from("daily_entries")
      .select(
        "location_id, sales_drinks_ttc, sales_ticket_ttc, sales_snack_ttc, sales_merchandise_ttc, sales_card_surcharge, exp_fnb_cash, exp_animal_care_cash, exp_bank_expenses"
      )
      .eq("organization_id", DEFAULT_ORG_ID)
      .gte("entry_date", rangeStartDate)
      .lt("entry_date", rangeEndDate),
    supabase
      .from("challenge_counters")
      .select("location_id, entry_count, snacks_sold")
      .eq("organization_id", DEFAULT_ORG_ID)
      .eq("month", month),
    supabase
      .from("locations")
      .select("id, name, external_id")
      .eq("organization_id", DEFAULT_ORG_ID),
    loadRevenueThresholdOverrides(),
    // Review tables join on the internal UUID when available (location_uuid),
    // with GBP TEXT fallback pre-migration — see review-location.ts.
    selectGbpRatings(supabase),
    selectReviewsCache(supabase, rangeStart, rangeEnd),
  ]);

  if (accountingResult.error) throw new Error(accountingResult.error.message);

  const uuidToGbp = new Map<string, string>();
  const gbpToInternalName = new Map<string, string>();
  const idToName = new Map<string, string>();
  for (const loc of locationsResult.data ?? []) {
    idToName.set(loc.id, loc.name as string);
    if (loc.external_id) {
      uuidToGbp.set(loc.id, loc.external_id);
      gbpToInternalName.set(loc.external_id, loc.name as string);
    }
  }
  const gbpToUuid = buildGbpToUuidMap(
    ((locationsResult.data ?? []) as Array<{ id: string; external_id: string | null }>),
  );
  // Canonical key shared with accounting/counters: GBP path when the shop
  // has one, else the internal UUID (or the TEXT id for reviews-only GBP
  // locations with no `locations` row).
  const toCanonicalId = (row: { location_id: string; location_uuid?: string | null }) => {
    const key = reviewJoinKey(row, gbpToUuid);
    return uuidToGbp.get(key) ?? key;
  };

  type AccAgg = {
    salesNetIncVat: number;
    salesGoodiesNet: number;
    salesTicketNet: number;
    opexSum: number;
    internalName: string | null;
  };
  const accByLoc = new Map<string, AccAgg>();
  for (const row of accountingResult.data ?? []) {
    const canonicalId = uuidToGbp.get(row.location_id) ?? row.location_id;
    const existing = accByLoc.get(canonicalId) ?? {
      salesNetIncVat: 0,
      salesGoodiesNet: 0,
      salesTicketNet: 0,
      opexSum: 0,
      internalName: gbpToInternalName.get(canonicalId) ?? null,
    };
    const rowSalesNet =
      (row.sales_drinks_ttc ?? 0) +
      (row.sales_ticket_ttc ?? 0) +
      (row.sales_snack_ttc ?? 0) +
      (row.sales_merchandise_ttc ?? 0) +
      (row.sales_card_surcharge ?? 0);
    existing.salesNetIncVat += rowSalesNet;
    existing.salesGoodiesNet += row.sales_merchandise_ttc ?? 0;
    existing.salesTicketNet += row.sales_ticket_ttc ?? 0;
    existing.opexSum +=
      (row.exp_fnb_cash ?? 0) + (row.exp_animal_care_cash ?? 0) + (row.exp_bank_expenses ?? 0);
    accByLoc.set(canonicalId, existing);
  }

  type EntryInputs = {
    entryCount: number | null;
    snacksSold: number | null;
  };
  const entriesByLoc = new Map<string, EntryInputs>();
  for (const r of entriesResult.data ?? []) {
    const canonicalId = uuidToGbp.get(r.location_id) ?? r.location_id;
    entriesByLoc.set(canonicalId, {
      entryCount: (r.entry_count ?? null) as number | null,
      snacksSold: (r.snacks_sold ?? null) as number | null,
    });
  }

  const gbpByLoc = new Map(
    ratingsRows.map((r) => [
      toCanonicalId(r),
      { title: r.location_title as string, avgRating: r.average_rating as number, totalCount: r.total_review_count as number },
    ])
  );

  type RevAgg = { title: string; count: number; ratingSum: number };
  const revByLoc = new Map<string, RevAgg>();
  for (const row of reviewsRows) {
    const key = toCanonicalId(row);
    const existing = revByLoc.get(key) ?? { title: row.location_title as string, count: 0, ratingSum: 0 };
    existing.count++;
    existing.ratingSum += row.star_rating as number;
    revByLoc.set(key, existing);
  }

  // Reviews-only GBP locations (e.g. Zen Resort Spa Chiang Mai) are reachable
  // from the reviews module but are not part of the challenges program —
  // without a `locations` row they have no sales/counters and would still
  // spawn a reviews-only challenge card.
  for (const id of Array.from(REVIEWS_ONLY_LOCATION_IDS)) {
    gbpByLoc.delete(id);
    revByLoc.delete(id);
  }

  const allIds = new Set([
    ...Array.from(accByLoc.keys()),
    ...Array.from(entriesByLoc.keys()),
    ...Array.from(gbpByLoc.keys()),
    ...Array.from(revByLoc.keys()),
  ]);

  const locations: LocationOverview[] = Array.from(allIds).map((locationId) => {
    const acc = accByLoc.get(locationId) ?? null;
    const inputs = entriesByLoc.get(locationId) ?? {
      entryCount: null,
      snacksSold: null,
    };
    const gbp = gbpByLoc.get(locationId);
    const rev = revByLoc.get(locationId);

    const title = acc?.internalName ?? gbp?.title ?? rev?.title ?? idToName.get(locationId) ?? locationId;
    const entryCount = inputs.entryCount;
    const snacksSold = inputs.snacksSold;

    const salesNetIncVat = acc?.salesNetIncVat ?? null;
    const salesGoodiesNet = acc?.salesGoodiesNet ?? null;
    let merchRatio: number | null = null;
    if (salesNetIncVat !== null && salesNetIncVat > 0 && salesGoodiesNet !== null) {
      merchRatio = salesGoodiesNet / salesNetIncVat;
    }
    let merchTier: 0 | 1 | 2 | 3 = 0;
    if (merchRatio !== null) {
      if (merchRatio >= MERCH_TIERS[0].threshold) merchTier = 3;
      else if (merchRatio >= MERCH_TIERS[1].threshold) merchTier = 2;
      else if (merchRatio >= MERCH_TIERS[2].threshold) merchTier = 1;
    }

    const revenueThreshold = thresholdOverrides.get(normalizeLocationKey(title)) ?? REVENUE_THRESHOLDS[normalizeLocationKey(title)] ?? null;
    const revenueUnlocked =
      revenueThreshold === null ? true : salesNetIncVat !== null && salesNetIncVat >= revenueThreshold;
    const revenueLocked = revenueThreshold !== null && !revenueUnlocked;
    const revenueRatio = revenueThreshold !== null ? (salesNetIncVat ?? 0) / revenueThreshold : null;

    // Merch bonus: tier amount ("montant prévu") × CA-achievement multiplier
    // (new rule from Nov 2026 — see MERCH_CA_TIERS in constants.ts).
    const merchPlannedBonus = MERCH_BONUS_BY_TIER[merchTier];
    const merchMultiplier = merchCaMultiplier(revenueRatio, month);
    const merchBonus = Math.round(merchPlannedBonus * merchMultiplier);
    const merchCaScaled = merchCaRuleApplies(month);

    let snackRatio: number | null = null;
    if (snacksSold !== null && entryCount !== null && entryCount > 0) {
      snackRatio = snacksSold / entryCount;
    }
    const snackTier = snackTierFor(snackRatio);
    const snackPasses = snackRatio !== null ? snackRatio >= SNACKS_THRESHOLD : null;
    const snackPlannedBonus = snackPlannedBonusFor(snackRatio, month);
    const snackBonus = snackPasses === true && !revenueLocked ? snackPlannedBonus : 0;

    let panierValue: number | null = null;
    if (salesNetIncVat !== null && acc?.salesTicketNet !== null && entryCount !== null && entryCount > 0) {
      panierValue = (salesNetIncVat - (acc?.salesTicketNet ?? 0)) / entryCount;
    }
    const panierPasses = panierValue !== null ? panierValue >= PANIER_THRESHOLD : null;
    const panierBonus = panierPasses === true && !revenueLocked ? PANIER_BONUS : 0;

    const opexSum = acc?.opexSum ?? null;
    let opexRatio: number | null = null;
    if (opexSum !== null && salesNetIncVat !== null && salesNetIncVat > 0) {
      opexRatio = opexSum / salesNetIncVat;
    }
    const opexThreshold = OPEX_THRESHOLD_DEFAULT;
    // Running costs only exist before Dec 2026 — from then on the challenge is
    // dropped (passes = null → hidden everywhere, bonus always 0).
    const opexPasses =
      runningCostsApply(month) && opexRatio !== null ? opexRatio < opexThreshold : null;
    const opexBonus = opexPasses === true && !revenueLocked ? OPEX_BONUS : 0;

    const revCount = rev?.count ?? 0;
    const revAvg = revCount > 0 ? Math.round(((rev?.ratingSum ?? 0) / revCount) * 10) / 10 : 0;
    const currentRating = gbp?.avgRating ?? 0;
    const ratingTarget = computeRatingTarget(currentRating);
    const volumeRatio = entryCount !== null && entryCount > 0 ? revCount / entryCount : null;
    const volumePass = volumeRatio !== null ? volumeRatio >= REVIEWS_VOLUME_THRESHOLD : null;
    const ratingPass =
      revCount >= REVIEWS_MIN_COUNT && currentRating > 0 && ratingTarget > 0
        ? revAvg >= ratingTarget
        : null;
    const volumeBonus = volumePass === true && !revenueLocked ? REVIEWS_VOLUME_BONUS : 0;
    const ratingBonus = ratingPass === true && !revenueLocked ? REVIEWS_RATING_BONUS : 0;

    const totalBonus = merchBonus + snackBonus + panierBonus + opexBonus + volumeBonus + ratingBonus;

    return {
      locationId,
      locationTitle: title,
      salesNetIncVat,
      salesGoodiesNet,
      salesTicketNet: acc?.salesTicketNet ?? null,
      opexSum,
      entryCount,
      snacksSold,
      revenue: {
        amount: salesNetIncVat,
        threshold: revenueThreshold,
        unlocked: revenueThreshold === null ? null : revenueUnlocked,
        ratio: revenueRatio,
      },
      merchandising: {
        ratio: merchRatio,
        tier: merchTier,
        plannedBonus: merchPlannedBonus,
        caMultiplier: merchMultiplier,
        caScaled: merchCaScaled,
        bonus: merchBonus,
      },
      snacks: { tier: snackTier, ratio: snackRatio, passes: snackPasses, plannedBonus: snackPlannedBonus, bonus: snackBonus },
      panierMoyen: { value: panierValue, passes: panierPasses, bonus: panierBonus },
      opex: { ratio: opexRatio, passes: opexPasses, threshold: opexThreshold, bonus: opexBonus },
      reviews: {
        count: revCount,
        avgRating: revAvg,
        currentRating,
        totalReviewCount: gbp?.totalCount ?? 0,
        ratingTarget,
        volumeRatio,
        volumePass,
        ratingPass,
        volumeBonus,
        ratingBonus,
      },
      totalBonus,
    };
  });

  locations.sort((a, b) => a.locationTitle.localeCompare(b.locationTitle));
  return locations;
}
