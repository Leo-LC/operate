"use client";

import { ChevronRightIcon, InfoIcon } from "lucide-react";
import type { LocationOverview } from "@/modules/challenges/overview-data";
import { shopColorKeyForOption, shopColorStyle } from "@/lib/shop-colors";
import {
  MERCH_TIERS,
  SNACKS_THRESHOLD,
  PANIER_THRESHOLD,
  REVIEWS_VOLUME_THRESHOLD,
  REVIEWS_MIN_COUNT,
} from "@/modules/challenges/constants";
import {
  buildTeamMetrics,
  buildTeamRowStates,
  shortLocationName,
  type TeamMetricRow,
  type TeamRowState,
} from "@/modules/challenges/team-metrics";
import { bangkokToday } from "@/lib/dates";

/**
 * Team view — one shop, one page: what the bonus looks like, the one gate
 * (shop sales target), where each challenge stands, and what to do this week.
 * Layout follows the approved team-facing proposal: money state first, a
 * single challenge table, three focus cards, the rules folded away.
 *
 * All figures come from buildTeamMetrics / buildTeamRowStates — no new
 * computation, month gating (running costs, snack tiers) stays as-is.
 */

function fmt(n: number | null, decimals = 0): string {
  if (n === null) return "—";
  return n.toLocaleString("en-GB", { maximumFractionDigits: decimals, minimumFractionDigits: decimals });
}

function currentMonthKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function isMonthPast(month: string): boolean {
  const [y, m] = month.split("-").map(Number);
  const now = new Date();
  return y < now.getFullYear() || (y === now.getFullYear() && m - 1 < now.getMonth());
}

function monthName(month: string): string {
  return new Date(`${month}-01T00:00:00`).toLocaleDateString("en", { month: "long" });
}

function todayLabel(): string {
  const iso = bangkokToday();
  const [y, , d] = iso.split("-");
  const monthShort = new Date(`${iso}T00:00:00`).toLocaleDateString("en", { month: "short" });
  return `${d} ${monthShort} ${y}`;
}

/** How far along a challenge is (0–1), for the "Almost there" state. Null = not computable. */
function progressFor(id: string, loc: LocationOverview): number | null {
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

type RowStatus = "met" | "almost" | "progress" | "nodata";

function rowStatus(state: TeamRowState, metric: TeamMetricRow, loc: LocationOverview): RowStatus {
  if (state.passes === null) return "nodata";
  if (state.passes === true) return "met";
  const p = progressFor(metric.id, loc);
  return p !== null && p >= 0.9 ? "almost" : "progress";
}

function StatusPill({ status, closed = false }: { status: RowStatus; closed?: boolean }) {
  if (status === "met") {
    return (
      <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-[var(--good-soft)] px-2.5 py-0.5 text-[11.5px] font-semibold text-[var(--good)]">
        <span aria-hidden="true">✓</span> Target met
      </span>
    );
  }
  if (status === "almost") {
    return closed ? <MissedPill /> : (
      <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-[var(--warn-soft)] px-2.5 py-0.5 text-[11.5px] font-semibold text-[var(--warn)]">
        <span aria-hidden="true">↗</span> Almost there
      </span>
    );
  }
  if (status === "progress") {
    return closed ? <MissedPill /> : (
      <span className="inline-flex whitespace-nowrap rounded-full bg-[var(--bg-2)] px-2.5 py-0.5 text-[11.5px] font-semibold text-[var(--fg-3)]">
        In progress
      </span>
    );
  }
  return (
    <span className="inline-flex whitespace-nowrap rounded-full border border-[var(--line)] px-2.5 py-0.5 text-[11.5px] font-semibold text-[var(--fg-4)]">
      No data
    </span>
  );
}

function MissedPill() {
  return (
    <span className="inline-flex whitespace-nowrap rounded-full bg-[var(--bg-2)] px-2.5 py-0.5 text-[11.5px] font-semibold text-[var(--fg-3)]">
      Missed
    </span>
  );
}

/**
 * Second line of the status cell: how the shop sales target conditions this
 * challenge. Merchandise has no flat gate, but from Nov 2026 its bonus scales
 * with the sales target (×1 / ×½ / ×0) — spelled out there instead.
 */
function conditionLine(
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

/**
 * On-track needle for the sales-target bar: where the bar should sit today for
 * the shop to reach its target by month end. Null outside the current month
 * and when the shop has no sales target.
 */
function onTrackFor(month: string, threshold: number | null) {
  if (threshold === null) return null;
  const today = bangkokToday();
  if (today.slice(0, 7) !== month) return null;
  const [year, monthNum] = month.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(year, monthNum, 0)).getUTCDate();
  const day = Number(today.slice(8, 10));
  return { ratio: day / daysInMonth, day, daysInMonth };
}

function SkeletonBlock({ className }: { className: string }) {
  return <div className={`animate-pulse rounded bg-[var(--bg-2)] ${className}`} />;
}

function LoadingDashboard() {
  return (
    <article className="flex flex-col gap-5 rounded-[var(--r-lg)] border border-[var(--line)] bg-[var(--surface)] p-5">
      <div className="flex items-start justify-between">
        <div className="flex flex-col gap-1.5">
          <SkeletonBlock className="h-3 w-32" />
          <SkeletonBlock className="h-6 w-56" />
        </div>
        <SkeletonBlock className="h-4 w-36" />
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <SkeletonBlock className="h-36 rounded-[var(--r-lg)]" />
        <SkeletonBlock className="h-36 rounded-[var(--r-lg)]" />
      </div>
      <SkeletonBlock className="h-64 rounded-[var(--r-lg)]" />
    </article>
  );
}

export function TeamLocationDashboard({
  loc,
  month,
  loading,
}: {
  loc?: LocationOverview;
  month?: string;
  loading: boolean;
}) {
  if (loading || !loc) return <LoadingDashboard />;

  const monthKey = month ?? currentMonthKey();
  const monthClosed = isMonthPast(monthKey);
  const inProgress = monthKey === currentMonthKey();
  const name = shortLocationName(loc.locationTitle);
  const { amount, threshold, unlocked, ratio } = loc.revenue;
  const salesReached = unlocked === true;
  const salesTargetSet = threshold !== null;

  const metrics = buildTeamMetrics(loc, monthKey);
  const states = buildTeamRowStates(loc, monthKey);
  const statuses = metrics.map((m, i) => rowStatus(states[i], m, loc));

  const metCount = statuses.filter((s) => s === "met").length;
  const inProgressCount = statuses.filter((s) => s === "progress" || s === "almost").length;
  const waitingBonus = states.reduce((sum, s) => sum + s.waiting, 0);
  const earnedBonus = loc.totalBonus;
  const hasData = statuses.some((s) => s !== "nodata");

  const pctOfTarget = salesTargetSet && ratio !== null ? Math.round(ratio * 100) : null;
  const onTrack = onTrackFor(monthKey, threshold);
  const remaining = salesTargetSet && amount !== null && amount < threshold ? threshold - amount : null;

  // ---- Hero money card: one state, one sentence ---------------------------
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
      lines: [
        "No challenge target met yet.",
        "The table below shows where to push first.",
      ],
    };
  })();

  // ---- Focus cards: the three most useful actions, not every metric -------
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
        const pa = progressFor(a.m.id, loc) ?? 0;
        const pb = progressFor(b.m.id, loc) ?? 0;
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

  return (
    <article className="flex flex-col gap-6 rounded-[var(--r-lg)] border border-[var(--line)] bg-[var(--surface)] p-5 md:p-6">
      {/* ---- Header band ---- */}
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-[11.5px] font-semibold uppercase tracking-[0.14em] text-[var(--fg-3)]">
            <span
              className="shop-dot"
              style={shopColorStyle(shopColorKeyForOption(loc.locationTitle)) ?? undefined}
              aria-hidden="true"
            />
            {name}
          </p>
          <h2 className="mt-1 text-[22px] font-semibold leading-tight tracking-tight text-[var(--fg)]">
            {monthName(monthKey)} challenges
          </h2>
          <p className="mt-0.5 text-[13px] text-[var(--fg-3)]">Your progress. Your next steps.</p>
        </div>
        <div className="text-right text-[12px] leading-relaxed text-[var(--fg-4)]">
          {inProgress ? (
            <p className="flex items-center justify-end gap-1.5 font-medium text-[var(--fg-2)]">
              <span className="inline-block size-1.5 rounded-full bg-[var(--good)]" aria-hidden="true" />
              Month in progress
            </p>
          ) : (
            <p>{monthClosed ? "Month closed" : "Month not started"}</p>
          )}
          {inProgress && <p>Updated {todayLabel()}</p>}
        </div>
      </header>

      {/* ---- Hero row: money state + the one gate ---- */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <section
          className="ch-team-hero flex flex-col justify-between gap-4 rounded-[var(--r-lg)] p-5"
          style={{ background: "var(--ch-hero)" }}
        >
          <p className="text-[11.5px] font-semibold uppercase tracking-[0.14em] text-[var(--ch-hero-fg-muted)]">
            {hero.label}
          </p>
          <p className="font-mono text-[34px] font-semibold leading-none tracking-tight text-[var(--ch-hero-fg)] tabular-nums">
            ฿{fmt(hero.value, 0)}
          </p>
          <div className="text-[13px] leading-relaxed text-[var(--ch-hero-fg-muted)]">
            <p>{hero.lines[0]}</p>
            <p>{hero.lines[1]}</p>
          </div>
        </section>

        <section className="flex flex-col gap-3 rounded-[var(--r-lg)] border border-[var(--line)] bg-[var(--surface)] p-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[14px] font-semibold text-[var(--fg)]">Shop sales target</h3>
            {pctOfTarget !== null && (
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ${
                  salesReached
                    ? "bg-[var(--good-soft)] text-[var(--good)]"
                    : "bg-[var(--bg-2)] text-[var(--fg-3)]"
                }`}
              >
                {pctOfTarget}% reached
              </span>
            )}
          </div>
          <p className="font-mono text-[22px] font-semibold tracking-tight text-[var(--fg)] tabular-nums">
            {amount !== null ? `฿${fmt(amount, 0)}` : "—"}
            {salesTargetSet && (
              <span className="text-[14px] font-medium text-[var(--fg-4)]"> / ฿{fmt(threshold, 0)}</span>
            )}
          </p>
          {salesTargetSet && (
            <div
              className="relative mt-0.5"
              role="progressbar"
              aria-label="Shop sales target progression"
              aria-valuenow={pctOfTarget ?? undefined}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div className="h-2 overflow-hidden rounded-full bg-[var(--bg-2)]">
                {pctOfTarget !== null && (
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${Math.min(100, pctOfTarget)}%`,
                      background: salesReached ? "var(--good)" : "var(--fg-3)",
                    }}
                  />
                )}
              </div>
              {onTrack && !salesReached && (
                <div
                  className="absolute -bottom-1 -top-1 w-[2px] -translate-x-1/2 rounded-full bg-[var(--fg)]"
                  style={{ left: `${onTrack.ratio * 100}%` }}
                  aria-hidden="true"
                  title={`On track — day ${onTrack.day}/${onTrack.daysInMonth}`}
                />
              )}
            </div>
          )}
          <p className="text-[13px] leading-relaxed text-[var(--fg-3)]">
            {salesTargetSet ? (
              amount === null ? (
                "No sales recorded yet this month."
              ) : remaining !== null ? (
                <>
                  <span className="font-mono font-semibold tabular-nums text-[var(--fg)]">฿{fmt(remaining, 0)} remaining</span>{" "}
                  to reach the monthly target
                </>
              ) : (
                <span className="font-medium text-[var(--good)]">
                  Sales target reached — gated bonuses are unlocked ✓
                </span>
              )
            ) : (
              "No sales target set for this shop — every earned bonus is paid."
            )}
          </p>
          {salesTargetSet && (
            <p className="text-[12px] leading-relaxed text-[var(--fg-4)]">
              This target unlocks bonuses for every challenge except merchandise.
            </p>
          )}
          {(loc.entryCount !== null || loc.snacksSold !== null) && (
            <p className="mt-auto border-t border-[var(--line)] pt-2 font-mono text-[11.5px] tabular-nums text-[var(--fg-4)]">
              {loc.entryCount !== null ? `${fmt(loc.entryCount, 0)} visitors` : "— visitors"}
              {loc.snacksSold !== null && ` · ${fmt(loc.snacksSold, 0)} animal food`}
            </p>
          )}
        </section>
      </div>

      {/* ---- Challenges table ---- */}
      <section className="flex flex-col gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h3 className="text-[16px] font-semibold text-[var(--fg)]">
            Your {metrics.length} challenges
          </h3>
          {hasData && (
            <p className="text-[12.5px] text-[var(--fg-3)]">
              <span className="font-mono font-semibold tabular-nums text-[var(--fg-2)]">{metCount}</span>{" "}
              target{metCount === 1 ? "" : "s"} met ·{" "}
              <span className="font-mono font-semibold tabular-nums text-[var(--fg-2)]">{inProgressCount}</span>{" "}
              {monthClosed ? "missed" : "in progress"}
            </p>
          )}
        </div>

        <div className="overflow-hidden rounded-[var(--r-lg)] border border-[var(--line)]">
          {/* Column heads — hidden on phones where rows stack */}
          <div className="hidden grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_9.5rem_6.5rem] gap-x-4 border-b border-[var(--line)] bg-[var(--bg-2)] px-4 py-2 text-[10px] font-semibold uppercase tracking-[0.1em] text-[var(--fg-4)] md:grid">
            <span>Challenge</span>
            <span>Current / Target</span>
            <span>Status</span>
            <span className="text-right">Bonus</span>
          </div>
          <ul className="divide-y divide-[var(--line)]">
            {metrics.map((m, i) => {
              const state = states[i];
              const status = statuses[i];
              const cond = conditionLine(m, state, salesReached, monthClosed);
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
              const bonusCell =
                status === "met" && !state.locked ? (
                  <>
                    <p className="font-mono text-[15px] font-semibold tabular-nums text-[var(--good)]">
                      ฿{fmt(state.earned, 0)}
                      {state.planned > 0 && state.earned < state.planned && (
                        <span className="ml-1 text-[11.5px] font-medium text-[var(--fg-4)]">/ ฿{fmt(state.planned, 0)}</span>
                      )}
                    </p>
                    <p className="text-[11.5px] leading-snug text-[var(--fg-4)]">
                      {state.planned > 0 && state.earned < state.planned ? "bonus ×½ earned" : "earned"}
                    </p>
                  </>
                ) : status === "met" && state.locked ? (
                  <>
                    <p className="font-mono text-[15px] font-semibold tabular-nums text-[var(--warn)]">฿{fmt(state.waiting, 0)}</p>
                    <p className="text-[11.5px] leading-snug text-[var(--fg-4)]">{monthClosed ? "not paid" : "to unlock"}</p>
                  </>
                ) : (
                  <>
                    <p className="text-[11.5px] leading-snug text-[var(--fg-4)]">up to</p>
                    <p className="font-mono text-[15px] font-semibold tabular-nums text-[var(--fg-3)]">฿{fmt(state.max, 0)}</p>
                  </>
                );
              return (
                <li
                  key={m.id}
                  className="grid gap-x-4 gap-y-2 px-4 py-3.5 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_9.5rem_6.5rem] md:items-center"
                >
                  <div className="min-w-0">
                    <p className="text-[14px] font-semibold leading-snug text-[var(--fg)]">{m.label}</p>
                    <p className="text-[12px] leading-snug text-[var(--fg-4)]">{m.subtitle}</p>
                  </div>
                  <div className="min-w-0">
                    <p className="text-[13px] leading-snug">
                      <span className="font-mono text-[17px] font-semibold tracking-tight text-[var(--fg)] tabular-nums">
                        {m.current}
                      </span>
                      <span className="ml-1.5 text-[12px] text-[var(--fg-4)]">/ {m.target} target</span>
                    </p>
                    <p className="mt-0.5 text-[12px] leading-snug text-[var(--fg-3)]">{actionLine}</p>
                  </div>
                  <div className="flex flex-col items-start gap-1 md:items-stretch">
                    <StatusPill status={status} closed={monthClosed} />
                    <p
                      className={`text-[11.5px] leading-snug ${
                        cond.tone === "warn" ? "text-[var(--warn)]" : "text-[var(--fg-4)]"
                      }`}
                    >
                      {cond.text}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-0.5 text-right">{bonusCell}</div>
                </li>
              );
            })}
          </ul>
        </div>

        {inProgress && (
          <p className="flex items-start gap-1.5 px-0.5 text-[12px] leading-relaxed text-[var(--fg-4)]">
            <InfoIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            <span>
              <span className="font-medium text-[var(--fg-3)]">Targets can still change.</span>{" "}
              Bonuses depend on the final month-end results; the amounts above are not confirmed payments.
            </span>
          </p>
        )}
      </section>

      {/* ---- Focus: three actions, numbered ---- */}
      {focusCards.length > 0 && (
        <section className="flex flex-col gap-3">
          <h3 className="text-[16px] font-semibold text-[var(--fg)]">
            {monthClosed ? "Lessons for next month" : "Focus this week"}
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {focusCards.map(({ m, i }, n) => (
              <div
                key={m.id}
                className="flex items-start gap-3 rounded-[var(--r-lg)] border border-[var(--line)] bg-[var(--surface)] p-4"
              >
                <span
                  className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-[var(--r-md)] bg-[var(--bg-2)] font-mono text-[12px] font-semibold text-[var(--fg-2)]"
                  aria-hidden="true"
                >
                  {n + 1}
                </span>
                <div className="min-w-0">
                  <p className="text-[14px] font-semibold leading-snug text-[var(--fg)]">
                    {statuses[i] === "met" ? "Keep your good results" : m.label}
                  </p>
                  <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--fg-3)]">
                    {statuses[i] === "met" ? m.achievedTip : m.adviceTip}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ---- How the bonus works — folded away ---- */}
      <details className="group rounded-[var(--r-lg)] border border-[var(--line)] bg-[var(--surface)] px-4 py-3 [&_summary::-webkit-details-marker]:hidden">
        <summary className="flex cursor-pointer list-none items-center gap-2 text-[13px] font-semibold text-[var(--fg-2)] transition-colors hover:text-[var(--fg)]">
          <span
            className="inline-block text-[var(--fg-4)] transition-transform group-open:rotate-90"
            aria-hidden="true"
          >
            <ChevronRightIcon className="size-3.5" />
          </span>
          How the bonus works
        </summary>
        <div className="mt-3 flex flex-col gap-2.5 border-t border-[var(--line)] pt-3 text-[12.5px] leading-relaxed text-[var(--fg-3)]">
          <p>
            Each challenge has a target. Hit it and the bonus is{" "}
            <span className="whitespace-nowrap rounded-full bg-[var(--good-soft)] px-2 py-px text-[11.5px] font-semibold text-[var(--good)]">
              Target met
            </span>{" "}
            — with one rule: apart from merchandise, bonuses are only paid if the shop also reaches its{" "}
            <span className="font-semibold text-[var(--fg)]">monthly sales target</span>.
          </p>
          <p>
            <span className="font-semibold text-[var(--fg)]">Almost there</span> means very close to the target —
            the action line under the number says exactly what is missing.{" "}
            <span className="font-semibold text-[var(--fg)]">In progress</span> means below the target.{" "}
            <span className="font-semibold text-[var(--fg)]">No data</span> means the counters have not synced yet.
          </p>
        </div>
      </details>
    </article>
  );
}
