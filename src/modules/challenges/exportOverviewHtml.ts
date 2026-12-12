import type { LocationOverview } from "@/modules/challenges/overview-data";
import {
  CHALLENGE_LABELS,
  TEAM_CHALLENGE_LABELS,
  legendItemsFor,
} from "./labels";
import {
  PANIER_BONUS,
  OPEX_BONUS,
  MERCH_TIERS,
  SNACKS_THRESHOLD,
  PANIER_THRESHOLD,
  REVIEWS_VOLUME_THRESHOLD,
  REVIEWS_MIN_COUNT,
  REVIEWS_VOLUME_BONUS,
  REVIEWS_RATING_BONUS,
  newRulesApply,
  runningCostsApply,
} from "./constants";
import type { MetricContext } from "./metric-context";
import {
  buildTeamMetrics,
  buildTeamRowStates,
  shortLocationName,
  type TeamMetricRow,
  type TeamRowState,
} from "./team-metrics";
import {
  buildRevenueContext,
  buildMerchContext,
  buildSnacksContext,
  buildPanierContext,
  buildOpexContext,
  buildReviewVolumeContext,
  buildReviewRatingContext,
} from "./metric-context";

const MERCH_TIER_LABELS = ["—", "7%+", "8%+", "9%+"];

function escHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function shortName(title: string): string {
  return title.replace(/^Capybara Coffee\s*/i, "").trim() || title;
}

function fmt(n: number | null, decimals = 0): string {
  if (n === null) return "—";
  return n.toLocaleString("en-GB", { maximumFractionDigits: decimals, minimumFractionDigits: decimals });
}

function pct(n: number | null): string {
  if (n === null) return "—";
  return `${(n * 100).toFixed(1)}%`;
}

function statusSymbol(passes: boolean | null): string {
  if (passes === true) return '<span class="pass">✓</span>';
  if (passes === false) return '<span class="fail">✗</span>';
  return '<span class="muted">—</span>';
}

function bonusCell(
  passes: boolean | null,
  bonus: number,
  locked: boolean,
  potentialBonus: number,
  teamMode?: boolean,
): string {
  if (passes === true && locked) {
    if (teamMode) {
      return `<span class="locked">${escHtml(CHALLENGE_LABELS.lockedUntilSalesTarget)}</span>`;
    }
    return `<span class="locked">Locked ${potentialBonus.toLocaleString()} ฿</span>`;
  }
  if (passes === true && bonus > 0) {
    return `<span class="pass">${bonus.toLocaleString()} ฿</span>`;
  }
  return "";
}

function teamContextHtml(ctx: MetricContext): string {
  const hint = ctx.hint ? `<br><span class="muted">${escHtml(ctx.hint)}</span>` : "";
  return `<strong>${escHtml(ctx.value)}</strong>${hint}`;
}

function metricSummaryCell(
  passes: boolean | null,
  value: string,
  bonus: number,
  locked: boolean,
  potentialBonus: number,
  teamMode?: boolean,
  teamContext?: MetricContext,
): string {
  const status = statusSymbol(passes);
  const bonusText = bonusCell(passes, bonus, locked, potentialBonus, teamMode);
  const valueHtml = teamMode && teamContext ? teamContextHtml(teamContext) : escHtml(value);
  return `${status} ${valueHtml}${bonusText ? `<br>${bonusText}` : ""}`;
}

function salesTargetCell(loc: LocationOverview, teamMode?: boolean): string {
  if (teamMode) {
    const ctx = buildRevenueContext(loc);
    const { unlocked } = loc.revenue;
    const status =
      unlocked === true
        ? '<span class="pass">Reached</span>'
        : unlocked === false
          ? '<span class="locked">Not reached</span>'
          : "";
    return `${statusSymbol(unlocked === true ? true : unlocked === false ? false : null)} ${teamContextHtml(ctx)}${status ? `<br>${status}` : ""}`;
  }

  const { amount, threshold, unlocked } = loc.revenue;
  if (threshold === null) {
    const amountStr = amount !== null ? fmt(amount, 0) : "—";
    return `<span class="muted">${amountStr} / ${escHtml(CHALLENGE_LABELS.salesTargetTbd)}</span>`;
  }
  const amountStr = amount !== null ? fmt(amount, 0) : "—";
  const thresholdStr = fmt(threshold, 0);
  if (unlocked === true) {
    return `<span class="pass">✓</span> ${amountStr} / ${thresholdStr} ฿<br><span class="pass">Reached</span>`;
  }
  if (unlocked === false) {
    return `<span class="fail">✗</span> ${amountStr} / ${thresholdStr} ฿<br><span class="locked">Not reached</span>`;
  }
  return `${amountStr} / ${thresholdStr} ฿`;
}

function buildSummaryRows(
  locations: LocationOverview[],
  teamMode: boolean | undefined,
  adjustedIds: Set<string> | undefined,
  month: string,
): string {
  return locations
    .map((loc, idx) => {
      const revenueLocked = loc.revenue.threshold !== null && loc.revenue.unlocked === false;
      const merchPasses = loc.merchandising.tier > 0 ? true : loc.merchandising.ratio !== null ? false : null;
      // Merch bonus is scaled by the sales target (Nov 2026+): 0× → "Locked", ½× → paid amount.
      const merchLocked = merchPasses === true && loc.merchandising.caMultiplier === 0;
      const rowCls = idx % 2 === 1 ? ' class="alt"' : "";
      // CA multiplier note (Nov 2026 rule): % of target reached + applied rate.
      const merchCaNote =
        loc.merchandising.caScaled && loc.revenue.ratio !== null
          ? `<br><span class="muted">CA ${Math.round(loc.revenue.ratio * 100)}% of target → ×${loc.merchandising.caMultiplier === 0.5 ? "½" : loc.merchandising.caMultiplier}</span>`
          : "";
      const adjustedTag = adjustedIds?.has(loc.locationId) ? ' <span class="adjusted-tag">Adjusted</span>' : "";

      return `<tr${rowCls}>
        <td class="shop">${escHtml(shortName(loc.locationTitle))}${adjustedTag}</td>
        <td>${salesTargetCell(loc, teamMode)}</td>
        <td class="bonus-total">${loc.totalBonus > 0 ? `<span class="pass">${loc.totalBonus.toLocaleString()} ฿</span>` : '<span class="muted">0 ฿</span>'}</td>
        <td>${metricSummaryCell(merchPasses, pct(loc.merchandising.ratio), loc.merchandising.bonus, merchLocked, loc.merchandising.plannedBonus, teamMode, teamMode ? buildMerchContext(loc) : undefined)}${merchCaNote}</td>
        <td>${metricSummaryCell(loc.snacks.passes, newRulesApply(month) && loc.snacks.ratio !== null ? `${Math.round(loc.snacks.ratio * 100)}/100` : loc.snacks.ratio !== null ? loc.snacks.ratio.toFixed(2) : "—", loc.snacks.bonus, revenueLocked, loc.snacks.plannedBonus, teamMode, teamMode ? buildSnacksContext(loc, month) : undefined)}</td>
        <td>${metricSummaryCell(loc.panierMoyen.passes, loc.panierMoyen.value !== null ? `${fmt(loc.panierMoyen.value, 0)} ฿` : "—", loc.panierMoyen.bonus, revenueLocked, PANIER_BONUS, teamMode, teamMode ? buildPanierContext(loc) : undefined)}</td>
        ${runningCostsApply(month) ? `<td>${metricSummaryCell(loc.opex.passes, pct(loc.opex.ratio), loc.opex.bonus, revenueLocked, OPEX_BONUS, teamMode, teamMode ? buildOpexContext(loc) : undefined)}</td>` : ""}
        <td>${metricSummaryCell(loc.reviews.volumePass, loc.reviews.volumeRatio !== null ? pct(loc.reviews.volumeRatio) : `${loc.reviews.count} reviews`, loc.reviews.volumeBonus, revenueLocked, REVIEWS_VOLUME_BONUS, teamMode, teamMode ? buildReviewVolumeContext(loc) : undefined)}</td>
        <td>${metricSummaryCell(loc.reviews.ratingPass, loc.reviews.count > 0 ? loc.reviews.avgRating.toFixed(1) : "—", loc.reviews.ratingBonus, revenueLocked, REVIEWS_RATING_BONUS, teamMode, teamMode ? buildReviewRatingContext(loc) : undefined)}</td>
      </tr>`;
    })
    .join("");
}

interface MetricDetail {
  label: string;
  value: string;
  target: string;
  passes: boolean | null;
  bonus: number;
  locked: boolean;
  potentialBonus: number;
}

function buildMetricDetails(loc: LocationOverview, teamMode: boolean | undefined, month: string): MetricDetail[] {
  const revenueLocked = loc.revenue.threshold !== null && loc.revenue.unlocked === false;
  const merchPasses = loc.merchandising.tier > 0 ? true : loc.merchandising.ratio !== null ? false : null;
  const merchLocked = merchPasses === true && loc.merchandising.caMultiplier === 0;
  const merchTarget = loc.merchandising.tier > 0 ? MERCH_TIER_LABELS[loc.merchandising.tier] : "≥ 7%";
  const merchCtx = buildMerchContext(loc);
  // CA multiplier note (Nov 2026 rule): % of target reached + applied rate.
  const merchCaSuffix =
    loc.merchandising.caScaled && loc.revenue.ratio !== null
      ? ` · CA ${Math.round(loc.revenue.ratio * 100)}% of target → ×${loc.merchandising.caMultiplier === 0.5 ? "½" : loc.merchandising.caMultiplier}`
      : "";
  const snacksCtx = buildSnacksContext(loc, month);
  const panierCtx = buildPanierContext(loc);
  const opexCtx = buildOpexContext(loc);
  const reviewVolCtx = buildReviewVolumeContext(loc);
  const reviewRatingCtx = buildReviewRatingContext(loc);

  const details: MetricDetail[] = [
    {
      label: teamMode ? TEAM_CHALLENGE_LABELS.productsPct : CHALLENGE_LABELS.productsPct,
      value: teamMode ? merchCtx.value : pct(loc.merchandising.ratio),
      target: teamMode ? (merchCtx.hint ?? merchTarget) : `${merchTarget}${merchCaSuffix}`,
      passes: merchPasses,
      bonus: loc.merchandising.bonus,
      locked: merchLocked,
      potentialBonus: loc.merchandising.plannedBonus,
    },
    {
      label: teamMode ? TEAM_CHALLENGE_LABELS.snacks : CHALLENGE_LABELS.snacks,
      // From Dec 2026 the display is per 100 visitors (45 / 55 / 65 tiers).
      value: teamMode
        ? snacksCtx.value
        : newRulesApply(month) && loc.snacks.ratio !== null
          ? `${Math.round(loc.snacks.ratio * 100)}/100`
          : loc.snacks.ratio !== null
            ? loc.snacks.ratio.toFixed(2)
            : "—",
      target: teamMode
        ? (snacksCtx.hint ?? (newRulesApply(month) ? "45/100 → ฿1,000" : "≥ 0.45"))
        : newRulesApply(month)
          ? "45 / 55 / 65 per 100 visitors"
          : "≥ 0.45",
      passes: loc.snacks.passes,
      bonus: loc.snacks.bonus,
      locked: revenueLocked,
      potentialBonus: loc.snacks.plannedBonus,
    },
    {
      label: teamMode ? TEAM_CHALLENGE_LABELS.spendPerVisit : CHALLENGE_LABELS.spendPerVisit,
      value: teamMode ? panierCtx.value : loc.panierMoyen.value !== null ? `${fmt(loc.panierMoyen.value, 0)} ฿` : "—",
      target: teamMode ? (panierCtx.hint ?? "≥ 190 ฿") : "≥ 190 ฿",
      passes: loc.panierMoyen.passes,
      bonus: loc.panierMoyen.bonus,
      locked: revenueLocked,
      potentialBonus: PANIER_BONUS,
    },
  ];

  // Running costs only exist before Dec 2026.
  if (runningCostsApply(month)) {
    details.push({
      label: teamMode ? TEAM_CHALLENGE_LABELS.runningCostsPct : CHALLENGE_LABELS.runningCostsPct,
      value: teamMode ? opexCtx.value : pct(loc.opex.ratio),
      target: teamMode ? (opexCtx.hint ?? "< 9.5%") : "< 9.5%",
      passes: loc.opex.passes,
      bonus: loc.opex.bonus,
      locked: revenueLocked,
      potentialBonus: OPEX_BONUS,
    });
  }

  details.push(
    {
      label: teamMode ? TEAM_CHALLENGE_LABELS.reviewCount : CHALLENGE_LABELS.reviewCount,
      value: teamMode ? reviewVolCtx.value : loc.reviews.volumeRatio !== null ? pct(loc.reviews.volumeRatio) : `${loc.reviews.count} reviews`,
      target: teamMode ? (reviewVolCtx.hint ?? "≥ 4%") : "≥ 4%",
      passes: loc.reviews.volumePass,
      bonus: loc.reviews.volumeBonus,
      locked: revenueLocked,
      potentialBonus: REVIEWS_VOLUME_BONUS,
    },
    {
      label: teamMode ? TEAM_CHALLENGE_LABELS.reviewRating : CHALLENGE_LABELS.reviewRating,
      value: teamMode ? reviewRatingCtx.value : loc.reviews.count > 0 ? loc.reviews.avgRating.toFixed(1) : "—",
      target: teamMode
        ? (reviewRatingCtx.hint ?? "—")
        : loc.reviews.currentRating > 0 && loc.reviews.ratingTarget > 0
          ? `≥ ${loc.reviews.ratingTarget.toFixed(1)}`
          : "—",
      passes: loc.reviews.ratingPass,
      bonus: loc.reviews.ratingBonus,
      locked: revenueLocked,
      potentialBonus: REVIEWS_RATING_BONUS,
    },
  );

  return details;
}

function buildLocationBlock(loc: LocationOverview, teamMode: boolean | undefined, adjustedIds: Set<string> | undefined, month: string): string {
  const { amount, threshold, unlocked } = loc.revenue;
  const name = escHtml(shortName(loc.locationTitle));
  const totalBonusCls = loc.totalBonus > 0 ? "pass" : "muted";
  const adjustedTag = adjustedIds?.has(loc.locationId) ? ' <span class="adjusted-tag">Adjusted display</span>' : "";

  let gateHtml = "";
  if (threshold !== null) {
    const gateCls = unlocked === true ? "gate-unlocked" : "gate-locked";
    const gateLabel = teamMode
      ? unlocked === true
        ? TEAM_CHALLENGE_LABELS.salesTargetReached
        : TEAM_CHALLENGE_LABELS.salesTarget
      : unlocked === true
        ? CHALLENGE_LABELS.salesTargetReached
        : CHALLENGE_LABELS.salesTarget;

    if (teamMode) {
      const ctx = buildRevenueContext(loc);
      gateHtml = `<div class="${gateCls}">
        <strong>${escHtml(gateLabel)}</strong> — ${teamContextHtml(ctx)}
      </div>`;
    } else {
      const amountStr = amount !== null ? fmt(amount, 0) : "—";
      gateHtml = `<div class="${gateCls}">
        <strong>${escHtml(gateLabel)}</strong> — ${amountStr} / ${fmt(threshold, 0)} ฿
      </div>`;
    }
  }

  const targetHeader = teamMode ? "Hint" : "Target";
  const metricHeader = teamMode ? "Challenge" : "Metric";
  const valueHeader = teamMode ? "Progress" : "Value";

  const metricRows = buildMetricDetails(loc, teamMode, month)
    .map((m) => {
      const bonusHtml = bonusCell(m.passes, m.bonus, m.locked, m.potentialBonus, teamMode);
      return `<tr>
        <td>${escHtml(m.label)}</td>
        <td class="num">${escHtml(m.value)}</td>
        <td class="muted">${escHtml(m.target)}</td>
        <td>${statusSymbol(m.passes)}</td>
        <td class="num">${bonusHtml}</td>
      </tr>`;
    })
    .join("");

  const visitorLabel = teamMode ? TEAM_CHALLENGE_LABELS.visitorCounts : CHALLENGE_LABELS.visitorCounts;
  const visitorLine = `${loc.entryCount !== null ? fmt(loc.entryCount, 0) : "—"} visitors · ${loc.snacksSold !== null ? fmt(loc.snacksSold, 0) : "—"} animal food sold`;

  return `<div class="location-block">
    <h2>${name} — <span class="${totalBonusCls}">${loc.totalBonus.toLocaleString()} ฿</span>${adjustedTag}</h2>
    ${gateHtml}
    <table class="detail-table">
      <thead><tr><th>${metricHeader}</th><th>${valueHeader}</th><th>${targetHeader}</th><th>Status</th><th>Bonus</th></tr></thead>
      <tbody>${metricRows}</tbody>
    </table>
    <h3>${escHtml(visitorLabel)}</h3>
    <p class="muted">${escHtml(visitorLine)}</p>
  </div>`;
}

function buildLegend(teamMode: boolean | undefined, month: string): string {
  const items = legendItemsFor(month, teamMode);
  return items
    .map(
      (item) =>
        `<div class="legend-item">
        <span class="legend-label">${escHtml(item.label)}</span>
        <span class="legend-max">${escHtml(item.max)}</span>
        <span class="legend-tiers">${escHtml(item.tiers)}</span>
      </div>`,
    )
    .join("");
}

const PRINT_CSS = [
  "*{box-sizing:border-box;margin:0;padding:0}",
  "body{font-family:system-ui,-apple-system,'Segoe UI',sans-serif;font-size:10px;color:#1a1a1a;background:#fff}",
  ".accent{height:5px;background:#1e3a8a;width:100%}",
  ".header{padding:14px 20px 10px;display:flex;justify-content:space-between;align-items:flex-start;border-bottom:1px solid #e5e7eb}",
  ".header-left h1{font-size:15px;font-weight:700;color:#111;margin-bottom:3px}",
  ".header-left .meta{font-size:11px;color:#6b7280}",
  ".header-right{text-align:right;font-size:10px;color:#9ca3af}",
  ".content{padding:12px 20px}",
  "h2{font-size:12px;margin:0 0 8px;padding-bottom:4px;border-bottom:1px solid #e5e7eb}",
  "h3{font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:0.05em;color:#6b7280;margin:10px 0 4px}",
  "table{border-collapse:collapse;width:100%}",
  "th{background:#1e3a8a;color:#fff;font-weight:600;font-size:9px;padding:5px 6px;text-align:left;letter-spacing:0.2px}",
  "th.num,td.num{text-align:right}",
  "td{padding:5px 6px;border-bottom:1px solid #f0f0f0;font-variant-numeric:tabular-nums;vertical-align:top;font-size:9.5px}",
  "tr.alt td{background:#f8fafc}",
  "td.shop{font-weight:600;color:#374151}",
  "td.bonus-total{font-weight:700}",
  ".pass{color:#16a34a;font-weight:700}",
  ".fail{color:#dc2626;font-weight:700}",
  ".locked{color:#b45309;font-weight:600}",
  ".warn{color:#d97706;font-weight:600}",
  ".muted{color:#9ca3af}",
  ".adjusted-tag{display:inline-block;font-size:8px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#92400e;background:#fef3c7;border:1px solid #fcd34d;border-radius:999px;padding:1px 7px;margin-left:6px;vertical-align:middle}",
  ".gate-unlocked{border:1px solid #16a34a;background:#f0fdf4;padding:6px 10px;border-radius:4px;margin-bottom:8px;font-size:9.5px}",
  ".gate-locked{border:1px solid #b45309;background:#fffbeb;padding:6px 10px;border-radius:4px;margin-bottom:8px;font-size:9.5px}",
  ".location-block{margin-top:0;padding-top:16px;page-break-inside:avoid;page-break-after:always;break-inside:avoid;break-after:page}",
  ".location-block:last-of-type{page-break-after:auto;break-after:auto}",
  ".summary-table{page-break-after:always;break-after:page}",
  ".detail-table{margin-bottom:4px}",
  ".legend{display:flex;flex-wrap:wrap;gap:8px;margin-top:16px;padding-top:12px;border-top:1px solid #e5e7eb}",
  ".legend-item{display:flex;flex-direction:column;gap:1px;border:1px solid #e5e7eb;border-radius:4px;padding:6px 10px;min-width:120px}",
  ".legend-label{font-size:9px;font-weight:600;text-transform:uppercase;letter-spacing:0.04em;color:#6b7280}",
  ".legend-max{font-size:11px;font-weight:600;font-variant-numeric:tabular-nums}",
  ".legend-tiers{font-size:9px;color:#9ca3af}",
  "@media print{@page{margin:8mm;size:landscape}body{-webkit-print-color-adjust:exact;print-color-adjust:exact}}",
].join("");

const TEAM_PRINT_CSS = [
  "*{box-sizing:border-box;margin:0;padding:0}",
  "body{font-family:system-ui,-apple-system,'Segoe UI',sans-serif;font-size:10.5px;color:#111827;background:#fff}",
  ".page{padding:14px 18px}",
  ".cover{display:flex;justify-content:space-between;align-items:flex-end;margin-bottom:14px;padding-bottom:10px;border-bottom:2px solid #111827}",
  ".cover-title{font-size:16px;font-weight:800;color:#111827}",
  ".cover-sub{font-size:9.5px;color:#6b7280;margin-top:2px}",
  ".cover-meta{font-size:9px;color:#6b7280;text-align:right}",
  // One shop per printed page, matching the on-screen one-dashboard-per-shop layout.
  ".dashboard{padding-bottom:10px;page-break-after:always;break-after:page}",
  ".dashboard:last-child{page-break-after:auto;break-after:auto}",
  // Header band: shop eyebrow + month title left, month state right.
  ".dash-head{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;margin-bottom:10px}",
  ".dash-eyebrow{font-size:8px;font-weight:700;text-transform:uppercase;letter-spacing:0.12em;color:#6b7280}",
  ".dash-title{font-size:17px;font-weight:700;color:#111827;margin-top:2px}",
  ".dash-tag{font-size:9px;color:#6b7280;margin-top:1px}",
  ".dash-state{text-align:right;font-size:8.5px;color:#9ca3af;line-height:1.5}",
  ".dash-state .live{font-weight:700;color:#374151}",
  ".live-dot{display:inline-block;width:5px;height:5px;border-radius:999px;background:#16a34a;margin-right:3px;vertical-align:1px}",
  // Hero row: green money-state card + the one gate (shop sales target).
  ".hero-row{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px}",
  ".hero-card{background:#1e4231;border-radius:10px;padding:12px 14px;display:flex;flex-direction:column;gap:7px}",
  ".hero-label{font-size:8px;font-weight:700;text-transform:uppercase;letter-spacing:0.1em;color:rgba(242,247,243,0.76)}",
  ".hero-value{font-size:25px;font-weight:700;line-height:1;font-variant-numeric:tabular-nums;color:#f2f7f3}",
  ".hero-line{font-size:8.5px;line-height:1.45;color:rgba(242,247,243,0.76)}",
  ".sales-card{border:1px solid #e5e7eb;border-radius:10px;padding:11px 14px}",
  ".sales-head{display:flex;justify-content:space-between;align-items:center;gap:8px}",
  ".sales-title{font-size:10.5px;font-weight:700;color:#111827}",
  ".pct-pill{border-radius:999px;padding:2px 8px;font-size:8.5px;font-weight:700;white-space:nowrap}",
  ".pct-on{background:#dcfce7;color:#15803d}",
  ".pct-off{background:#f3f4f6;color:#4b5563}",
  ".sales-amount{font-size:16px;font-weight:700;font-variant-numeric:tabular-nums;margin-top:4px;color:#111827}",
  ".sales-amount .of{font-size:10px;font-weight:500;color:#9ca3af}",
  ".bar{position:relative;height:7px;margin-top:6px}",
  ".bar-track{position:absolute;inset:0;border-radius:999px;background:#f3f4f6}",
  ".bar-fill{position:absolute;top:0;bottom:0;left:0;border-radius:999px}",
  ".bar-needle{position:absolute;top:-2px;bottom:-2px;width:2px;border-radius:2px;background:#111827}",
  ".sales-note{font-size:8.5px;line-height:1.45;color:#6b7280;margin-top:6px}",
  ".sales-note strong{color:#111827}",
  ".sales-note .pass{color:#15803d;font-weight:600}",
  ".gate-note{font-size:8px;color:#9ca3af;margin-top:3px}",
  ".sales-visitors{font-size:8.5px;color:#9ca3af;border-top:1px solid #f3f4f6;padding-top:4px;margin-top:6px;font-variant-numeric:tabular-nums}",
  // Challenges table.
  ".tbl-head-row{display:flex;justify-content:space-between;align-items:baseline;gap:12px;margin:0 0 5px}",
  ".tbl-title{font-size:11.5px;font-weight:700;color:#111827}",
  ".tbl-counts{font-size:8.5px;color:#6b7280}",
  ".tbl-counts strong{color:#374151;font-variant-numeric:tabular-nums}",
  ".chtable{width:100%;border-collapse:separate;border-spacing:0;border:1px solid #e5e7eb;border-radius:8px;overflow:hidden}",
  ".chtable th{background:#f3f4f6;font-size:7.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#9ca3af;padding:5px 9px;text-align:left}",
  ".chtable th.r{text-align:right}",
  ".chtable td{padding:7px 9px;border-top:1px solid #f3f4f6;vertical-align:top}",
  ".chtable tr:first-child td{border-top:none}",
  ".ch-name{font-size:9.5px;font-weight:700;color:#111827;line-height:1.3}",
  ".ch-sub{font-size:7.5px;color:#9ca3af;margin-top:1px;line-height:1.3}",
  ".ch-cur{font-size:12.5px;font-weight:700;font-variant-numeric:tabular-nums;color:#111827}",
  ".ch-tgt{font-size:8px;color:#9ca3af;margin-left:2px}",
  ".ch-action{font-size:8px;color:#4b5563;margin-top:1px;line-height:1.35}",
  ".pill{display:inline-block;border-radius:999px;padding:2px 8px;font-size:8px;font-weight:700;white-space:nowrap}",
  ".pill-met{background:#dcfce7;color:#15803d}",
  ".pill-almost{background:#fef3c7;color:#92400e}",
  ".pill-progress{background:#f3f4f6;color:#4b5563}",
  ".pill-missed{background:#f3f4f6;color:#4b5563}",
  ".pill-nodata{background:#fff;border:1px solid #e5e7eb;color:#9ca3af}",
  ".cond{font-size:7.5px;margin-top:2px;line-height:1.3}",
  ".cond-warn{color:#92400e}",
  ".cond-muted{color:#9ca3af}",
  ".td-status{width:7rem}",
  ".td-bonus{width:5.5rem;text-align:right;white-space:nowrap}",
  ".bonus-big{font-size:11px;font-weight:700;font-variant-numeric:tabular-nums}",
  ".bonus-earned{color:#15803d}",
  ".bonus-waiting{color:#92400e}",
  ".bonus-max{color:#6b7280;font-weight:600;font-size:9px}",
  ".bonus-sub{font-size:8px;color:#9ca3af;margin-top:1px}",
  ".honesty{font-size:8.5px;color:#9ca3af;line-height:1.45;margin-top:5px}",
  ".honesty strong{color:#6b7280;font-weight:600}",
  // Focus: three numbered action cards.
  ".focus-title{font-size:11.5px;font-weight:700;color:#111827;margin:12px 0 6px}",
  ".focus-row{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}",
  ".focus-card{display:flex;gap:7px;border:1px solid #e5e7eb;border-radius:8px;padding:8px 10px}",
  ".focus-num{flex:none;width:14px;height:14px;border-radius:4px;background:#f3f4f6;color:#374151;font-size:8px;font-weight:700;display:flex;align-items:center;justify-content:center;margin-top:1px}",
  ".focus-label{font-size:9px;font-weight:700;color:#111827;line-height:1.3}",
  ".focus-tip{font-size:8px;color:#6b7280;margin-top:2px;line-height:1.45}",
  // How the bonus works — print has no collapse, so a compact rules box.
  ".how{border:1px solid #e5e7eb;background:#f9fafb;border-radius:8px;padding:8px 12px;margin-top:12px;font-size:8px;line-height:1.5;color:#4b5563}",
  ".how strong{color:#111827}",
  ".pass{color:#15803d}.warn{color:#92400e}.muted{color:#6b7280}",
  "@media print{@page{margin:8mm;size:portrait}body{-webkit-print-color-adjust:exact;print-color-adjust:exact}}",
].join("");

type TeamRowStatus = "met" | "almost" | "progress" | "missed" | "nodata";

function teamStatusPill(status: TeamRowStatus, monthClosed: boolean): string {
  if (status === "met") return '<span class="pill pill-met">✓ Target met</span>';
  if (status === "almost") return monthClosed ? '<span class="pill pill-missed">Missed</span>' : '<span class="pill pill-almost">↗ Almost there</span>';
  if (status === "progress") return monthClosed ? '<span class="pill pill-missed">Missed</span>' : '<span class="pill pill-progress">In progress</span>';
  if (status === "missed") return '<span class="pill pill-missed">Missed</span>';
  return '<span class="pill pill-nodata">No data</span>';
}

function isMonthPast(month: string): boolean {
  const [y, m] = month.split("-").map(Number);
  const now = new Date();
  return y < now.getFullYear() || (y === now.getFullYear() && m - 1 < now.getMonth());
}

function currentMonthKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/** How far along a challenge is (0–1), for the "Almost there" state. Null = not computable. */
function teamProgressFor(id: string, loc: LocationOverview): number | null {
  switch (id) {
    case "merch":
      return loc.merchandising.ratio !== null
        ? Math.min(1, loc.merchandising.ratio / MERCH_TIERS[2].threshold)
        : null;
    case "snacks":
      return loc.snacks.ratio !== null ? Math.min(1, loc.snacks.ratio / SNACKS_THRESHOLD) : null;
    case "spend":
      return loc.panierMoyen.value !== null
        ? Math.min(1, loc.panierMoyen.value / PANIER_THRESHOLD)
        : null;
    case "reviews":
      return loc.reviews.volumeRatio !== null
        ? Math.min(1, loc.reviews.volumeRatio / REVIEWS_VOLUME_THRESHOLD)
        : null;
    case "rating":
      return loc.reviews.ratingTarget > 0 && loc.reviews.count >= REVIEWS_MIN_COUNT
        ? Math.min(1, loc.reviews.avgRating / loc.reviews.ratingTarget)
        : null;
    default:
      // Running costs are "keep below" — no meaningful progress toward the target.
      return null;
  }
}

function teamRowStatus(state: TeamRowState, metric: TeamMetricRow, loc: LocationOverview): TeamRowStatus {
  if (state.passes === null) return "nodata";
  if (state.passes === true) return "met";
  const p = teamProgressFor(metric.id, loc);
  return p !== null && p >= 0.9 ? "almost" : "progress";
}

/**
 * Second line of the status cell: how the shop sales target conditions this
 * challenge. Merchandise has no flat gate, but from Nov 2026 its bonus scales
 * with the sales target (×1 / ×½ / ×0) — spelled out there instead.
 */
function teamConditionLine(
  metric: TeamMetricRow,
  state: TeamRowState,
  salesReached: boolean,
  monthClosed: boolean,
): { text: string; tone: "muted" | "warn" } {
  if (metric.id === "merch") {
    if (state.passes === true && state.earned === 0) {
      return { text: "Sales target below 50% — bonus ×0", tone: "warn" };
    }
    if (state.passes === true && state.planned > 0 && state.earned < state.planned) {
      return { text: "Sales target 50–75% — bonus ×½", tone: "warn" };
    }
    return { text: "No shop sales condition", tone: "muted" };
  }
  if (monthClosed) {
    return salesReached
      ? { text: "Sales target was reached", tone: "muted" }
      : { text: "Sales target missed", tone: "warn" };
  }
  return salesReached
    ? { text: "Sales target reached ✓", tone: "muted" }
    : { text: "Shop sales target required", tone: "warn" };
}

/** On-track needle position for the sales-target bar (current month only). */
function teamOnTrackFor(month: string, threshold: number | null) {
  if (threshold === null) return null;
  if (month !== currentMonthKey()) return null;
  const now = new Date();
  const [year, monthNum] = month.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(year, monthNum, 0)).getUTCDate();
  return { ratio: now.getDate() / daysInMonth };
}

function buildTeamDashboardBlock(loc: LocationOverview, month: string): string {
  const name = escHtml(shortLocationName(loc.locationTitle));
  const { amount, threshold, unlocked, ratio } = loc.revenue;
  const salesReached = unlocked === true;
  const salesTargetSet = threshold !== null;
  const monthClosed = isMonthPast(month);
  const inProgress = month === currentMonthKey();
  const monthLabel = new Date(`${month}-01T00:00:00`).toLocaleDateString("en", { month: "long" });
  const todayLabel = new Date().toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric" });

  const metrics = buildTeamMetrics(loc, month);
  const states = buildTeamRowStates(loc, month);
  const statuses = metrics.map((m, i) => teamRowStatus(states[i], m, loc));

  const metCount = statuses.filter((s) => s === "met").length;
  const inProgressCount = statuses.filter((s) => s === "progress" || s === "almost").length;
  const waitingBonus = states.reduce((sum, s) => sum + s.waiting, 0);
  const earnedBonus = loc.totalBonus;
  const hasData = statuses.some((s) => s !== "nodata");

  const pctOfTarget = salesTargetSet && ratio !== null ? Math.round(ratio * 100) : null;
  const onTrack = teamOnTrackFor(month, threshold);
  const remaining = salesTargetSet && amount !== null && amount < threshold ? threshold - amount : null;

  // ---- Hero money card: one state, one sentence (mirrors the on-screen comp) ----
  const hero = (() => {
    if (waitingBonus > 0) {
      return {
        label: monthClosed ? "Bonus not paid" : "Bonus waiting to unlock",
        value: waitingBonus,
        lines: [
          monthClosed
            ? `${metCount} challenge target${metCount === 1 ? "" : "s"} were met.`
            : `${metCount} challenge target${metCount === 1 ? "" : "s"} currently met.`,
          monthClosed
            ? "The shop sales target was missed, so these bonuses were not paid."
            : "Reach the shop sales target and maintain these results until month-end.",
        ],
      };
    }
    if (earnedBonus > 0) {
      return {
        label: "Bonus earned",
        value: earnedBonus,
        lines: [
          `${metCount} challenge target${metCount === 1 ? "" : "s"} met.`,
          monthClosed
            ? "Paid with this month's results."
            : "Keep these results until month-end for the bonus to be paid.",
        ],
      };
    }
    if (!hasData) {
      return {
        label: inProgress || !monthClosed ? "Bonus to build" : "No bonus earned",
        value: 0,
        lines: [
          "No challenge data yet this month.",
          inProgress ? "Numbers appear as sales come in." : "This month has no recorded activity.",
        ],
      };
    }
    return {
      label: "Bonus to build",
      value: 0,
      lines: ["No challenge target met yet.", "The table below shows where to push first."],
    };
  })();

  const salesLine = !salesTargetSet
    ? "No sales target set for this shop — every earned bonus is paid."
    : amount === null
      ? "No sales recorded yet this month."
      : remaining !== null
        ? `<strong>฿${fmt(remaining, 0)} remaining</strong> to reach the monthly target`
        : '<span class="pass">Sales target reached — gated bonuses are unlocked ✓</span>';

  const barWidth = pctOfTarget !== null ? Math.min(100, pctOfTarget) : 0;
  const barFill = salesReached ? "#16a34a" : "#9ca3af";

  const tableRows = metrics
    .map((m, i) => {
      const state = states[i];
      const status = statuses[i];
      const cond = teamConditionLine(m, state, salesReached, monthClosed);
      const actionLine =
        status === "met"
          ? state.locked
            ? monthClosed
              ? "Bonus not paid — sales target was missed."
              : "Paid once the shop sales target is reached."
            : (m.gapSecondary ?? "Target hit — bonus paid.")
          : status === "nodata"
            ? "Waiting for data."
            : (m.gapSecondary ?? m.gapPrimary);
      const bonusHtml =
        status === "met" && !state.locked
          ? `<div class="bonus-big bonus-earned">฿${fmt(state.earned, 0)}${state.planned > 0 && state.earned < state.planned ? `<span class="bonus-sub"> / ฿${fmt(state.planned, 0)}</span>` : ""}</div><div class="bonus-sub">${state.planned > 0 && state.earned < state.planned ? "bonus ×½ earned" : "earned"}</div>`
          : status === "met" && state.locked
            ? `<div class="bonus-big bonus-waiting">฿${fmt(state.waiting, 0)}</div><div class="bonus-sub">${monthClosed ? "not paid" : "to unlock"}</div>`
            : `<div class="bonus-sub">up to</div><div class="bonus-max">฿${fmt(state.max, 0)}</div>`;
      return `<tr>
        <td><div class="ch-name">${escHtml(m.label)}</div><div class="ch-sub">${escHtml(m.subtitle)}</div></td>
        <td><span class="ch-cur">${escHtml(m.current)}</span><span class="ch-tgt">/ ${escHtml(m.target)} target</span><div class="ch-action">${escHtml(actionLine)}</div></td>
        <td class="td-status">${teamStatusPill(status, monthClosed)}<div class="cond ${cond.tone === "warn" ? "cond-warn" : "cond-muted"}">${escHtml(cond.text)}</div></td>
        <td class="td-bonus">${bonusHtml}</td>
      </tr>`;
    })
    .join("");

  // ---- Focus cards: the three most useful actions, not every metric ----
  const focusCards = (() => {
    const actionable = metrics
      .map((m, i) => ({ m, i, status: statuses[i] }))
      .filter(({ m, status }) => {
        if (status === "nodata") return false;
        if (status === "met") return false;
        return m.adviceTip.trim().length > 0;
      })
      .sort((a, b) => {
        // Almost-there first, then the closest-to-target challenges.
        const pa = teamProgressFor(a.m.id, loc) ?? 0;
        const pb = teamProgressFor(b.m.id, loc) ?? 0;
        return pb - pa;
      })
      .slice(0, 3);
    if (actionable.length > 0) return actionable;
    // Everything met (or nothing actionable): keep-the-results reminders.
    return metrics
      .map((m, i) => ({ m, i, status: statuses[i] }))
      .filter(({ m }) => m.achievedTip.trim().length > 0)
      .slice(0, 3);
  })();

  const focusHtml =
    focusCards.length > 0
      ? `<div class="focus-title">${monthClosed ? "Lessons for next month" : "Focus this week"}</div>
    <div class="focus-row">${focusCards
      .map(
        ({ m, i }, n) => `<div class="focus-card">
        <div class="focus-num">${n + 1}</div>
        <div><div class="focus-label">${statuses[i] === "met" ? "Keep your good results" : escHtml(m.label)}</div>
        <div class="focus-tip">${escHtml(statuses[i] === "met" ? m.achievedTip : m.adviceTip)}</div></div>
      </div>`,
      )
      .join("")}</div>`
      : "";

  const monthState = inProgress
    ? `<div class="live"><span class="live-dot"></span>Month in progress</div><div>Updated ${escHtml(todayLabel)}</div>`
    : `<div>${monthClosed ? "Month closed" : "Month not started"}</div>`;

  return `<div class="dashboard">
    <div class="dash-head">
      <div>
        <div class="dash-eyebrow">${name}</div>
        <div class="dash-title">${escHtml(monthLabel)} challenges</div>
        <div class="dash-tag">Your progress. Your next steps.</div>
      </div>
      <div class="dash-state">${monthState}</div>
    </div>

    <div class="hero-row">
      <div class="hero-card">
        <div class="hero-label">${escHtml(hero.label)}</div>
        <div class="hero-value">฿${fmt(hero.value, 0)}</div>
        <div class="hero-line">${escHtml(hero.lines[0])}<br>${escHtml(hero.lines[1])}</div>
      </div>
      <div class="sales-card">
        <div class="sales-head">
          <div class="sales-title">Shop sales target</div>
          ${pctOfTarget !== null ? `<span class="pct-pill ${salesReached ? "pct-on" : "pct-off"}">${pctOfTarget}% reached</span>` : ""}
        </div>
        <div class="sales-amount">${amount !== null ? `฿${fmt(amount, 0)}` : "—"}${salesTargetSet ? `<span class="of"> / ฿${fmt(threshold!, 0)}</span>` : ""}</div>
        ${
          salesTargetSet
            ? `<div class="bar"><div class="bar-track"></div>${
                pctOfTarget !== null ? `<div class="bar-fill" style="width:${barWidth}%;background:${barFill}"></div>` : ""
              }${onTrack && !salesReached ? `<div class="bar-needle" style="left:${(onTrack.ratio * 100).toFixed(1)}%"></div>` : ""}</div>`
            : ""
        }
        <div class="sales-note">${salesLine}</div>
        ${salesTargetSet ? `<div class="gate-note">This target unlocks bonuses for every challenge except merchandise.</div>` : ""}
        ${
          loc.entryCount !== null || loc.snacksSold !== null
            ? `<div class="sales-visitors">${loc.entryCount !== null ? `${fmt(loc.entryCount, 0)} visitors` : "— visitors"}${loc.snacksSold !== null ? ` · ${fmt(loc.snacksSold, 0)} animal food` : ""}</div>`
            : ""
        }
      </div>
    </div>

    <div class="tbl-head-row">
      <div class="tbl-title">Your ${metrics.length} challenges</div>
      ${hasData ? `<div class="tbl-counts"><strong>${metCount}</strong> target${metCount === 1 ? "" : "s"} met · <strong>${inProgressCount}</strong> ${monthClosed ? "missed" : "in progress"}</div>` : ""}
    </div>
    <table class="chtable">
      <thead><tr><th>Challenge</th><th>Current / Target</th><th>Status</th><th class="r">Bonus</th></tr></thead>
      <tbody>${tableRows}</tbody>
    </table>
    ${inProgress ? `<div class="honesty"><strong>Targets can still change.</strong> Bonuses depend on the final month-end results; the amounts above are not confirmed payments.</div>` : ""}

    ${focusHtml}

    <div class="how">
      <strong>How the bonus works.</strong> Each challenge has a target. Hit it and the bonus is
      <span class="pill pill-met">✓ Target met</span> — with one rule: apart from merchandise, bonuses are only paid if the shop also reaches its
      <strong>monthly sales target</strong>. <strong>Almost there</strong> means very close to the target —
      the action line under the number says exactly what is missing. <strong>In progress</strong> means below the target.
      <strong>No data</strong> means the counters have not synced yet.
    </div>
  </div>`;
}

function buildTeamPrintHtml(locations: LocationOverview[], month: string): string {
  const monthLabel = new Date(`${month}-01T00:00:00`).toLocaleDateString("en", {
    month: "long",
    year: "numeric",
  });
  const generated = new Date().toLocaleDateString("en", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const title = `Monthly Challenge — ${monthLabel}`;
  const dashboards = locations.map((loc) => buildTeamDashboardBlock(loc, month)).join("");

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escHtml(title)}</title><style>${TEAM_PRINT_CSS}</style></head><body>
<div class="page">
  <div class="cover">
    <div><div class="cover-title">${escHtml(title)}</div><div class="cover-sub">${locations.length} shop${locations.length === 1 ? "" : "s"} · Status: Target met / Almost there / In progress / Missed · Bonuses are gated by the shop sales target (except merchandise)</div></div>
    <div class="cover-meta">Capybara Coffee<br>Generated ${escHtml(generated)}</div>
  </div>
  ${dashboards}
</div>
<script>window.onload=function(){window.print();}<\/script>
</body></html>`;
}

export function buildOverviewPrintHtml(
  locations: LocationOverview[],
  month: string,
  opts?: { summaryOnly?: boolean; teamMode?: boolean; adjustedIds?: string[] },
): string {
  const teamMode = opts?.teamMode ?? false;
  const adjustedIds = opts?.adjustedIds ? new Set(opts.adjustedIds) : undefined;

  if (teamMode && !opts?.summaryOnly) {
    return buildTeamPrintHtml(locations, month);
  }

  const monthLabel = new Date(`${month}-01T00:00:00`).toLocaleDateString("en", {
    month: "long",
    year: "numeric",
  });
  const totalEarned = locations.reduce((s, l) => s + l.totalBonus, 0);
  const generated = new Date().toLocaleDateString("en", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const titlePrefix = teamMode ? "Team challenges" : "Challenges";
  const summaryOnly = opts?.summaryOnly ?? false;
  const title = summaryOnly
    ? `${titlePrefix} — ${monthLabel} — Summary`
    : teamMode
      ? `${titlePrefix} — ${monthLabel} — All shops`
      : `Operations — ${monthLabel}`;

  const labels = teamMode ? TEAM_CHALLENGE_LABELS : CHALLENGE_LABELS;
  const summaryHeaders = [
    "Shop",
    labels.salesTarget,
    "Total bonus",
    labels.productsPct,
    labels.snacks,
    labels.spendPerVisit,
    // Running costs only exist before Dec 2026.
    ...(runningCostsApply(month) ? [labels.runningCostsPct] : []),
    labels.reviewCount,
    labels.reviewRating,
  ]
    .map((h) => `<th>${escHtml(h)}</th>`)
    .join("");

  const locationBlocks = summaryOnly
    ? ""
    : locations.map((loc) => buildLocationBlock(loc, teamMode, adjustedIds, month)).join("");

  const headerTag = teamMode ? "Team — Performance" : "Internal — Performance";
  const summaryTableCls = summaryOnly ? "" : ' class="summary-table"';

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escHtml(title)}</title><style>${PRINT_CSS}</style></head><body>
<div class="accent"></div>
<div class="header">
  <div class="header-left">
    <h1>${escHtml(title)}</h1>
    <div class="meta">Total earned: ${totalEarned.toLocaleString()} ฿ across ${locations.length} shop${locations.length === 1 ? "" : "s"}</div>
  </div>
  <div class="header-right">Capybara Coffee<br>Generated ${escHtml(generated)}<br>${escHtml(headerTag)}</div>
</div>
<div class="content">
  <table${summaryTableCls}>
    <thead><tr>${summaryHeaders}</tr></thead>
    <tbody>${buildSummaryRows(locations, teamMode, adjustedIds, month)}</tbody>
  </table>
  ${locationBlocks}
  <div class="legend">${buildLegend(teamMode, month)}</div>
</div>
<script>window.onload=function(){window.print();}<\/script>
</body></html>`;
}
