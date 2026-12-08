"use client";

import * as React from "react";
import { motion, useMotionValue, useSpring } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { shopColorKeyForOption, shopColorStyle, shopColorVar } from "@/lib/shop-colors";
import { Pill } from "@/components/ui/pill";
import { PillButton } from "@/components/ui/pill-button";
import { KpiStat } from "@/components/ui/kpi-stat";
import { cn } from "@/lib/utils";
import { RefreshCwIcon, ClockIcon, HistoryIcon, BarChart3Icon, LayoutDashboardIcon, PieChartIcon, StoreIcon, TicketIcon, type LucideIcon } from "lucide-react";
import { DateRangePicker, ShopMultiSelect, DateNavGroup } from "@/components/ui/filters";
import { ControlledTabs, type ControlledTab } from "@/components/ui/module-tabs";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, ReferenceLine } from "recharts";
import { bangkokNow, toBangkokDate } from "@/lib/dates";
import { fmtTHB, fmtInt, fmtPct } from "../lib/format";
import { PaymentDonut } from "./PaymentDonut";

import { bangkokToday, parseDay, capitalizeShop, addDays } from "@/lib/loyverse/dates";
import { groupStoresByLocation, type GroupedStore } from "@/modules/loyverse/lib/group-stores";
import { EntriesDrinksModal } from "./EntriesDrinksModal";
import { AnalysisPanel } from "./AnalysisPanel";
import { PriceCheckPanel } from "./PriceCheckPanel";
import { ShiftsPreview } from "./ShiftsPreview";
import { bangkokYesterday } from "@/lib/dates";

function daysBetween(from: string, to: string): number {
  const a = parseDay(from);
  const b = parseDay(to);
  if (!a || !b) return 1;
  return Math.round((b.getTime() - a.getTime()) / 86400000) + 1;
}

/**
 * Section label living *outside* the card, above it: a quiet icon (fg-4, so it
 * decorates the hierarchy without shouting), the 13px title, and an optional
 * right-aligned note in caption grey. Every block of the dashboard uses it
 * (Hourly sales / Breakdown / By shop) so the page reads as a sequence of
 * named sections instead of a stack of anonymous cards.
 */
function SectionHeading({
  icon: Icon,
  title,
  note,
}: {
  icon: LucideIcon;
  title: string;
  note?: React.ReactNode;
}) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <h2 className="flex items-center gap-1.5 text-[13px] font-medium leading-snug text-[var(--fg)]">
        <Icon className="size-3.5 shrink-0 text-[var(--fg-4)]" aria-hidden="true" />
        {title}
      </h2>
      {note ? <span className="text-[11px] text-[var(--fg-4)]">{note}</span> : null}
    </div>
  );
}

type DashboardKpis = {
  revenue_total: number;
  vat_7: number;
  ticket_count: number;
  receipt_count: number;
  snacks_sold: number;
  drinks_sold: number;
  store_count: number;
  avg_ticket: number;
  delta_vs_week_ago_pct: number | null;
  delta_vs_prev_period_pct?: number | null;
  prev_revenue_total?: number;
};
type PerStore = {
  account_key: string;
  store_id: string;
  location_id: string | null;
  date: string;
  revenue_total: number;
  ticket_count: number;
  receipt_count: number;
  snacks_sold: number;
  drinks_sold: number;
  avg_ticket: number;
  buckets: { drinks: number; ticket: number; snack: number; goodies: number; surcharge: number };
  payments: { cash: number; scan: number; credit_card: number };
  unmapped: { line_items: number; payments: number };
};
type DashboardData = {
  date_range: { start: string; end: string; days: number; prev_start?: string; prev_end?: string };
  kpis: DashboardKpis;
  per_store: PerStore[];
  snapshots: Array<{ date: string; revenue_total: number; account_key: string; store_id: string; vat_7?: number; ticket_count?: number; tickets_sold?: number; receipt_count?: number; snacks_sold?: number; sale_count?: number; refund_count?: number; location_id?: string | null; sales_drinks_net?: number; sales_ticket_net?: number; sales_snack_net?: number; sales_goodies_net?: number; sales_card_surcharge?: number; payment_cash?: number; payment_scan?: number; payment_credit_card?: number } & Record<string, unknown>>;
  prev_snapshots?: Array<Record<string, unknown>>;
};
type StatusData = {
  configured: boolean;
  accounts: { key: string; label: string }[];
  account_count: number;
  last_run: {
    id: string;
    status: string;
    triggered_by: string;
    started_at: string;
    finished_at: string | null;
    duration_ms: number | null;
    total_snapshots: number;
    per_account: { account_key: string; stores: number; snapshots: number; error?: string }[];
    error: string | null;
  } | null;
  snapshot_count: number;
  error: string | null;
};

/**
 * Ranked bar list shared by "Revenue mix" and "Revenue by shop".
 *
 * - Optional per-row `qty` renders a quantity column with a header row, so the
 *   Revenue mix card shows quantity + amount + share of revenue together.
 * - Optional per-row `color`/`dot` may only carry an identity that already
 *   exists elsewhere in the app (shop pigments for "Revenue by shop") — never
 *   index-assigned decoration, which is why the old donuts were dropped.
 */
type RankedBarDatum = {
  label: string;
  value: number;
  qty?: number;
  color?: string;
  dot?: string;
};

function RankedBars({ data }: { data: RankedBarDatum[] }) {
  const total = data.reduce((s, d) => s + d.value, 0);
  if (total === 0) return <div className="py-6 text-center text-sm text-[var(--fg-4)]">No data</div>;
  const sorted = [...data].filter((d) => d.value > 0).sort((a, b) => b.value - a.value);
  const max = Math.max(...sorted.map((d) => d.value));
  const showQty = sorted.some((d) => d.qty !== undefined);
  return (
    <div className="flex flex-col gap-2 py-1">
      {showQty && (
        <div style={{ display: "flex", alignItems: "baseline", gap: 10, padding: "2px 0 6px", borderBottom: "1px solid var(--line)" }}>
          <span className="text-[10px] font-medium uppercase tracking-wide text-[var(--fg-4)]" style={{ flex: "0 0 28%" }}>
            Bucket
          </span>
          <span className="text-[10px] font-medium uppercase tracking-wide text-[var(--fg-4)]" style={{ flex: "0 0 34px", textAlign: "right" }}>
            Qty
          </span>
          <span style={{ flex: 1 }} aria-hidden="true" />
          <span className="flex items-baseline gap-1.5 text-[10px] font-medium uppercase tracking-wide text-[var(--fg-4)]" style={{ flex: "0 0 auto" }}>
            <span style={{ width: 64, textAlign: "right" }}>THB</span>
            <span style={{ width: 40, textAlign: "right" }}>%</span>
          </span>
        </div>
      )}
      {sorted.map((d) => (
        <div key={d.label} style={{ display: "flex", alignItems: "center", gap: 10, padding: "4px 0" }}>
          <span className="flex items-center gap-1.5 text-xs text-[var(--fg-3)]" style={{ flex: "0 0 28%", minWidth: 0 }}>
            {d.dot && <span className="shop-dot" style={{ "--shop-color": d.dot } as React.CSSProperties} aria-hidden="true" />}
            <span style={{ whiteSpace: "normal", lineHeight: 1.25 }}>{d.label}</span>
          </span>
          {showQty && (
            <span className="font-mono text-[10px] tabular-nums text-[var(--fg-4)]" style={{ flex: "0 0 34px", textAlign: "right" }}>
              {d.qty !== undefined ? fmtInt(d.qty) : "—"}
            </span>
          )}
          <span style={{ flex: 1, height: 8, borderRadius: 999, background: "var(--ui-series-track)", overflow: "hidden", minWidth: 0 }}>
            <span
              style={{
                display: "block",
                height: "100%",
                width: `${Math.max(3, (d.value / max) * 100)}%`,
                borderRadius: 999,
                background: d.color ?? "var(--ui-series-primary)",
              }}
            />
          </span>
          <span className="flex items-center justify-end gap-1.5" style={{ flex: "0 0 auto" }}>
            <span className="font-mono text-xs tabular-nums text-[var(--fg-2)]">{fmtTHB(d.value)}</span>
            <span className="font-mono text-[10px] tabular-nums text-[var(--fg-4)]" style={{ width: 40, textAlign: "right" }}>{fmtPct(d.value, total)}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

function HourlyBarChart({ data, avgMode = false, nowHour }: { data: { hour: number; revenue: number; count: number }[]; avgMode?: boolean; nowHour?: number }) {
  const filtered = data.filter((d) => d.hour >= 9 && d.hour <= 21);
  const display = filtered.length ? filtered : data;
  const chartData = display.map((d) => ({ hour: `${d.hour}h`, revenue: d.revenue, count: d.count }));
  // Day-in-progress marker: without it, bars stopping at the current hour read
  // as "quiet day" instead of "day not finished yet".
  const showNow = nowHour !== undefined && display.some((d) => d.hour === nowHour);
  return (
    <div className="h-[220px] w-full outline-none [&:focus]:outline-none [&_*:focus]:outline-none" tabIndex={-1} style={{ outline: "none" }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={chartData} margin={{ top: 14, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--line-2)" vertical={false} />
          <XAxis dataKey="hour" tick={{ fontSize: 11, fill: "var(--fg-4)" }} axisLine={false} tickLine={false} />
          <YAxis tickFormatter={(v) => fmtTHB(v as number)} tick={{ fontSize: 10, fill: "var(--fg-4)" }} axisLine={false} tickLine={false} width={72} />
          {showNow && (
            <ReferenceLine
              x={`${nowHour}h`}
              stroke="var(--fg-4)"
              strokeDasharray="3 3"
              label={{ value: "now", position: "top", fontSize: 10, fill: "var(--fg-4)" }}
            />
          )}
          <Tooltip
            cursor={{ fill: "var(--line-2)" }}
            content={({ active, payload }) => {
              if (!active || !payload?.[0]) return null;
              const p = payload[0].payload as { hour: string; revenue: number; count: number };
              return (
                <div className="rounded-md border border-[var(--line)] bg-[var(--surface)] px-3 py-2 shadow-md">
                  <div className="text-xs font-medium text-[var(--fg)]">{p.hour}</div>
                  <div className="font-mono text-xs tabular-nums text-[var(--bronze)]">
                    {fmtTHB(p.revenue)}{avgMode ? " / day" : ""}
                  </div>
                  <div className="text-[11px] text-[var(--fg-4)]">
                    {avgMode ? `${p.count.toFixed(1)} tickets / day` : `${p.count} receipts`}
                  </div>
                </div>
              );
            }}
          />
          <Bar dataKey="revenue" fill="var(--bronze)" radius={[6, 6, 0, 0]} maxBarSize={36} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function DailyBarChart({ data, onSelectDate }: { data: { date: string; revenue: number }[]; onSelectDate?: (date: string) => void }) {
  if (data.length === 0) return <div className="py-6 text-center text-sm text-[var(--fg-4)]">No data</div>;
  const chartData = data.map((d) => ({ date: d.date.slice(5), fullDate: d.date, revenue: d.revenue }));
  return (
    <div className="h-[240px] w-full outline-none [&:focus]:outline-none [&_*:focus]:outline-none" tabIndex={-1} style={{ outline: "none" }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }} barCategoryGap={chartData.length < 10 ? "22%" : "14%"}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--line-2)" vertical={false} />
          <XAxis dataKey="date" tick={{ fontSize: 11, fill: "var(--fg-4)" }} axisLine={false} tickLine={false} />
          <YAxis tickFormatter={(v) => fmtTHB(v as number)} tick={{ fontSize: 10, fill: "var(--fg-4)" }} axisLine={false} tickLine={false} width={72} />
          <Tooltip
            cursor={{ fill: "var(--line-2)" }}
            content={({ active, payload }) => {
              if (!active || !payload?.[0]) return null;
              const p = payload[0].payload as { fullDate: string; revenue: number };
              return (
                <div className="rounded-md border border-[var(--line)] bg-[var(--surface)] px-3 py-2 shadow-md">
                  <div className="text-xs font-medium text-[var(--fg)]">{p.fullDate}</div>
                  <div className="font-mono text-xs tabular-nums text-[var(--bronze)]">{fmtTHB(p.revenue)}</div>
                  {onSelectDate && <div className="text-[10px] text-[var(--fg-4)]">Click to view day</div>}
                </div>
              );
            }}
          />
          <Bar
            dataKey="revenue"
            fill="var(--bronze)"
            radius={[6, 6, 0, 0]}
            maxBarSize={56}
            barSize={undefined}
            cursor={onSelectDate ? "pointer" : undefined}
            onClick={(entry) => {
              const d = (entry as unknown as { fullDate?: string })?.fullDate ?? (entry as unknown as { payload?: { fullDate?: string } })?.payload?.fullDate;
              if (d && onSelectDate) onSelectDate(d);
            }}
            style={{ outline: "none" } as React.CSSProperties}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/* The floating filter bar parks this far below the topbar — not glued to it —
   and keeps that offset in every state, so pinning never shifts it. */
const FILTER_BAR_OFFSET_PX = 10;
const FILTER_BAR_TOP = `calc(var(--topbar-h) + ${FILTER_BAR_OFFSET_PX}px)`;
/* Spring that smooths the scroll-scrubbed morph of the date selector (and
   of the pills making room): it chases the scroll-linked targets, giving
   the scrub a soft, fluid feel without lagging far behind. */
const FILTER_MORPH_SPRING: { type: "spring"; stiffness: number; damping: number } = {
  type: "spring",
  stiffness: 340,
  damping: 36,
};
/* gap-2 between the date slot and the pills inside the bar row. */
const ROW_GAP_PX = 8;

export function LoyverseDashboard({ canSync = true, isOwner = false }: { canSync?: boolean; isOwner?: boolean }) {
  // "Analysis" est la tab produit/CA détaillée : owner uniquement (direction et
  // les autres rôles ne voient que le dashboard).
  const [activeTab, setActiveTab] = React.useState("dashboard");
  const tabs: ControlledTab[] = React.useMemo(
    () => [
      { value: "dashboard", label: "Dashboard", icon: LayoutDashboardIcon },
      ...(isOwner
        ? [
            { value: "analysis", label: "Analysis", icon: BarChart3Icon, visibilityKey: "tab:loyverse.analysis" },
            { value: "shifts", label: "Shifts (veille)", icon: ClockIcon, visibilityKey: "tab:loyverse.shifts" },
            { value: "price-check", label: "Price Check", icon: TicketIcon, visibilityKey: "tab:loyverse.price-check" },
          ]
        : []),
    ],
    [isOwner],
  );
  const [dateRange, setDateRange] = React.useState<{ from: string; to: string }>(() => {
    const t = bangkokToday();
    return { from: t, to: t };
  });
  const rangeDays = React.useMemo(() => daysBetween(dateRange.from, dateRange.to), [dateRange]);
  const effectiveEnd = dateRange.to;
  /* Day navigation: shift the WHOLE range by ±1 day (day-by-day use is the
     main scene; ranges keep their length). */
  const shiftRange = React.useCallback((delta: number) => {
    setDateRange((r) => ({ from: addDays(r.from, delta), to: addDays(r.to, delta) }));
  }, []);
  const [selectedStores, setSelectedStores] = React.useState<string[]>([]);
  // A shop filter is active = at least one shop explicitly picked (All shops
  // is the module's default state, nothing picked).
  const shopFilterActive = selectedStores.length > 0;
  // Sticky filter bar: "stuck" = pinned just below the topbar (with a small
  // breathing gap), detected from the bar's own viewport position (exact,
  // no sentinel offset games).
  const filterBarRef = React.useRef<HTMLDivElement | null>(null);
  const [filterBarStuck, setFilterBarStuck] = React.useState(false);

  /* One-shot morph of the date selector, triggered at the docking
     threshold. The date slot is ALWAYS rendered inside the bar — hidden
     with All shops, but still holding its layout space — so the bar's
     box and the pills' wrap are identical in every state: toggling a
     filter only flips a visibility class, nothing ever re-flows. While
     a shop filter is active the date sits on the action row's line at
     the top of the page (the pills filling its slot); when the bar
     docks under the topbar the FULL morph plays once — the date glides
     down onto the pills line, the pills slide right to make room — and
     the FULL reverse plays when the bar undocks on the way up. No
     scroll-scrubbed in-between poses: the state is binary and each
     crossing plays the whole animation. Deactivating while the bar is
     pinned releases it smoothly: the children morph home and the bar
     itself glides up behind the topbar while fading, before quietly
     returning to its natural (relative) place. Springs chase the
     targets so every leg stays fluid. */
  const actionRowRef = React.useRef<HTMLDivElement | null>(null);
  const barRowRef = React.useRef<HTMLDivElement | null>(null);
  const dateSlotRef = React.useRef<HTMLDivElement | null>(null);
  const shopActiveRef = React.useRef(false);
  const stuckRef = React.useRef(false);
  const releasingRef = React.useRef(false);
  const releaseTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const [releasing, setReleasing] = React.useState(false);
  const checkRef = React.useRef<() => void>(() => {});
  const dateYTarget = useMotionValue(0);
  const pillsXTarget = useMotionValue(0);
  const barYTarget = useMotionValue(0);
  const barOpacityTarget = useMotionValue(1);
  const dateY = useSpring(dateYTarget, FILTER_MORPH_SPRING);
  const pillsX = useSpring(pillsXTarget, FILTER_MORPH_SPRING);
  const barY = useSpring(barYTarget, FILTER_MORPH_SPRING);
  const barOpacity = useSpring(barOpacityTarget, FILTER_MORPH_SPRING);

  React.useEffect(
    () => () => {
      if (releaseTimer.current) clearTimeout(releaseTimer.current);
    },
    [],
  );

  React.useLayoutEffect(() => {
    const topbarH =
      parseInt(getComputedStyle(document.documentElement).getPropertyValue("--topbar-h"), 10) || 44;
    let firstRun = true;
    const check = () => {
      const bar = filterBarRef.current;
      const actionRow = actionRowRef.current;
      const barRow = barRowRef.current;
      if (!bar || !actionRow || !barRow) return;
      const active = shopActiveRef.current;
      // The bar is sticky while a filter is active OR a release animation
      // is still flying it out. "Stuck" carries a small hysteresis band so
      // scrolling around the docking point never flaps the morph on/off.
      const barTop = bar.getBoundingClientRect().top;
      const stuck =
        (active || releasingRef.current) &&
        (barTop <= topbarH + FILTER_BAR_OFFSET_PX + 1 ||
          (stuckRef.current && barTop <= topbarH + FILTER_BAR_OFFSET_PX + 13));
      stuckRef.current = stuck;
      setFilterBarStuck(stuck);
      // Geometry measured live: the rest offset directly while the bar
      // sits at its natural place, the chrome math once pinned (identical:
      // net gap 8 + border 1 + py-2 top 8).
      const arRect = actionRow.getBoundingClientRect();
      const restOffset = stuck
        ? arRect.height + 17
        : barRow.getBoundingClientRect().top - arRect.top;
      // One-shot morph, not a scrub: the threshold IS the docking. Each
      // crossing flips the state and the springs then play the whole
      // animation — a partial, scroll-held pose never exists.
      const morphed = active && stuck;
      const slotW = (dateSlotRef.current?.offsetWidth ?? 0) + ROW_GAP_PX;
      dateYTarget.set(morphed ? 0 : -restOffset);
      pillsXTarget.set(morphed ? 0 : -slotW);
      if (firstRun) {
        // First pass runs before the browser paints: land the springs
        // directly on their targets so the page never loads mid-slide.
        firstRun = false;
        dateY.jump(dateYTarget.get());
        pillsX.jump(pillsXTarget.get());
      }
    };
    checkRef.current = check;
    check();
    window.addEventListener("scroll", check, { passive: true });
    window.addEventListener("resize", check);
    return () => {
      window.removeEventListener("scroll", check);
      window.removeEventListener("resize", check);
    };
  }, [dateYTarget, pillsXTarget]);

  // Handoff when the shop filter toggles — visibility only, zero reflow.
  // Activating reveals the bar's date: it opens from exactly where the
  // selector visually sat (the action row) — seamless at the top of the
  // page, one clean glide in from above when deep in the page. Both the
  // springs AND their targets are seeded with that position: framer
  // only animates a CHANGING target, so seeding guarantees the glide
  // plays when the scroll check then moves the targets. Deactivating
  // while the bar is pinned does not teleport it away: the bar stays
  // sticky for a short release — the children morph home, the bar glides
  // up behind the topbar while fading — then quietly returns to its
  // natural (relative) place. Elsewhere the handoff is instant.
  React.useLayoutEffect(() => {
    shopActiveRef.current = shopFilterActive;
    if (releaseTimer.current) {
      clearTimeout(releaseTimer.current);
      releaseTimer.current = null;
    }
    if (shopFilterActive) {
      // (Re)activation cancels any in-flight release: the bar snaps home
      // first so every measurement below reads a clean, untransformed
      // layout — then it springs into place.
      const wasReleasing = releasingRef.current;
      releasingRef.current = false;
      setReleasing(false);
      barYTarget.set(0);
      barOpacityTarget.set(1);
      if (wasReleasing) {
        barY.jump(0);
        barOpacity.jump(1);
      }
      const actionRow = actionRowRef.current;
      const barRow = barRowRef.current;
      const swapFromY =
        actionRow && barRow
          ? actionRow.getBoundingClientRect().top - barRow.getBoundingClientRect().top
          : 0;
      const swapPillsX = -((dateSlotRef.current?.offsetWidth ?? 0) + ROW_GAP_PX);
      dateYTarget.set(swapFromY);
      dateY.jump(swapFromY);
      pillsXTarget.set(swapPillsX);
      pillsX.jump(swapPillsX);
      checkRef.current();
      return;
    }
    if (stuckRef.current) {
      // Deactivating deep in the page: smooth release instead of a
      // teleport. The check (active is now false) has the children morph
      // home; here the bar itself flies out, then quietly un-sticks once
      // the springs have settled.
      const bar = filterBarRef.current;
      if (bar) {
        const r = bar.getBoundingClientRect();
        barYTarget.set(-(r.bottom + 20));
        barOpacityTarget.set(0);
      }
      releasingRef.current = true;
      setReleasing(true);
      checkRef.current();
      releaseTimer.current = setTimeout(() => {
        releaseTimer.current = null;
        releasingRef.current = false;
        setReleasing(false);
        barYTarget.set(0);
        barY.jump(0);
        barOpacityTarget.set(1);
        barOpacity.jump(1);
        checkRef.current();
      }, 650);
      return;
    }
    // Deactivating at rest or mid-scroll (bar not pinned): instant.
    releasingRef.current = false;
    setReleasing(false);
    checkRef.current();
    dateY.jump(dateYTarget.get());
    pillsX.jump(pillsXTarget.get());
  }, [shopFilterActive, dateY, pillsX, dateYTarget, pillsXTarget, barY, barOpacity, barYTarget, barOpacityTarget]);

  const [data, setData] = React.useState<DashboardData | null>(null);
  const [status, setStatus] = React.useState<StatusData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [syncing, setSyncing] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [syncError, setSyncError] = React.useState<string | null>(null);
  const [hourlyData, setHourlyData] = React.useState<{ hour: number; revenue: number; count: number }[] | null>(null);
  const [hourlyLoading, setHourlyLoading] = React.useState(false);
  // Multi-day: By day / By hour switch + Daily average (typical day) / Period total (cumulative) mode
  const [chartView, setChartView] = React.useState<"day" | "hour">("day");
  const [hourlyMode, setHourlyMode] = React.useState<"avg" | "total">("avg");
  const [rangeHourlyData, setRangeHourlyData] = React.useState<{ hour: number; revenue: number; count: number }[] | null>(null);
  const [rangeHourlyLoading, setRangeHourlyLoading] = React.useState(false);

  const fetchDashboard = React.useCallback(async (endStr: string, days: number): Promise<DashboardData | null> => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/loyverse/dashboard?date=${endStr}&days=${days}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Dashboard fetch failed");
      setData(json as DashboardData);
      return json as DashboardData;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchStatus = React.useCallback(async () => {
    try {
      const res = await fetch("/api/loyverse/status", { cache: "no-store" });
      const json = await res.json();
      if (res.ok) setStatus(json as StatusData);
    } catch {
      // ignore
    }
  }, []);

  React.useEffect(() => {
    fetchDashboard(effectiveEnd, rangeDays);
    fetchStatus();
  }, [effectiveEnd, rangeDays, fetchDashboard, fetchStatus]);

  const allStoresRaw = React.useMemo(() => data?.per_store ?? [], [data?.per_store]);
  // One card per SHOP (location): old + new POS of the same shop merge here,
  // keeping continuous history. Unmapped rows group by store (as before).
  // Declared before the hourly effects (used inside them).
  const groupedStores: GroupedStore[] = React.useMemo(
    () => groupStoresByLocation(allStoresRaw),
    [allStoresRaw],
  );
  // RULE: the only shops are Nexus locations (admin/locations). Rows without a
  // location (unknown/new POS not yet attached) are hidden from this view —
  // they stay visible in the mapping/unmapped tools until attached.
  // Declared before the hourly effects (used inside them).
  const mappedStores: GroupedStore[] = React.useMemo(
    () => groupedStores.filter((g) => g.location_id),
    [groupedStores],
  );

  React.useEffect(() => {
    if (rangeDays !== 1 || !data?.per_store.length) {
      setHourlyData(null);
      return;
    }
    const storesToFetch = selectedStores.length === 0 ? mappedStores : mappedStores.filter((s) => selectedStores.includes(s.groupKey) || selectedStores.includes(s.store_id) || selectedStores.includes(s.account_key));
    if (storesToFetch.length === 0) {
      setHourlyData(null);
      return;
    }
    setHourlyLoading(true);
    Promise.all(
      storesToFetch.map((store) =>
        fetch(`/api/loyverse/hourly?date=${effectiveEnd}&store_id=${store.store_id}&account_key=${store.account_key}`, { cache: "no-store" })
          .then((r) => r.json())
          .then((j) => (j.hourly as { hour: number; revenue: number; count: number }[] | undefined) ?? [])
          .catch(() => [] as { hour: number; revenue: number; count: number }[])
      )
    )
      .then((results) => {
        const merged = new Map<number, { revenue: number; count: number }>();
        for (let h = 9; h <= 21; h++) merged.set(h, { revenue: 0, count: 0 });
        for (const arr of results) {
          for (const entry of arr) {
            const cur = merged.get(entry.hour);
            if (cur) {
              cur.revenue += entry.revenue;
              cur.count += entry.count;
            } else {
              merged.set(entry.hour, { revenue: entry.revenue, count: entry.count });
            }
          }
        }
        const hourly = Array.from(merged.entries())
          .sort(([a], [b]) => a - b)
          .map(([hour, v]) => ({ hour, revenue: v.revenue, count: v.count }));
        const hasData = hourly.some((h) => h.revenue > 0);
        setHourlyData(hasData ? hourly : hourly);
      })
      .finally(() => setHourlyLoading(false));
  }, [effectiveEnd, rangeDays, selectedStores, data, mappedStores]);

  // Multi-day, By hour view: one call per shop over the whole period (from/to),
  // accumulated by the API. Average = cumulative / days (typical day).
  React.useEffect(() => {
    if (rangeDays <= 1 || chartView !== "hour" || !data?.per_store.length) {
      setRangeHourlyData(null);
      return;
    }
    const storesToFetch = selectedStores.length === 0 ? mappedStores : mappedStores.filter((s) => selectedStores.includes(s.groupKey) || selectedStores.includes(s.store_id) || selectedStores.includes(s.account_key));
    if (storesToFetch.length === 0) {
      setRangeHourlyData(null);
      return;
    }
    setRangeHourlyLoading(true);
    Promise.all(
      storesToFetch.map((store) =>
        fetch(`/api/loyverse/hourly?from=${dateRange.from}&to=${dateRange.to}&store_id=${store.store_id}&account_key=${store.account_key}`, { cache: "no-store" })
          .then((r) => r.json())
          .then((j) => (j.hourly as { hour: number; revenue: number; count: number }[] | undefined) ?? [])
          .catch(() => [] as { hour: number; revenue: number; count: number }[])
      )
    )
      .then((results) => {
        const merged = new Map<number, { revenue: number; count: number }>();
        for (let h = 9; h <= 21; h++) merged.set(h, { revenue: 0, count: 0 });
        for (const arr of results) {
          for (const entry of arr) {
            const cur = merged.get(entry.hour);
            if (cur) {
              cur.revenue += entry.revenue;
              cur.count += entry.count;
            } else {
              merged.set(entry.hour, { revenue: entry.revenue, count: entry.count });
            }
          }
        }
        setRangeHourlyData(
          Array.from(merged.entries())
            .sort(([a], [b]) => a - b)
            .map(([hour, v]) => ({ hour, revenue: v.revenue, count: v.count }))
        );
      })
      .finally(() => setRangeHourlyLoading(false));
  }, [chartView, dateRange.from, dateRange.to, rangeDays, selectedStores, data, mappedStores]);

  const handleSync = async () => {
    setSyncing(true);
    setSyncError(null);
    try {
      const body: Record<string, unknown> = {};
      if (rangeDays > 1) body.days = rangeDays;
      if (rangeDays === 1 && effectiveEnd !== bangkokToday()) body.dates = [effectiveEnd];
      const res = await fetch("/api/loyverse/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Sync failed");
      await Promise.all([fetchDashboard(effectiveEnd, rangeDays), fetchStatus()]);
    } catch (e) {
      setSyncError(e instanceof Error ? e.message : String(e));
    } finally {
      setSyncing(false);
    }
  };

  // Owner-only: sync the selected range, refresh, then persist the per-shop
  // entries/drinks snapshot into the history table. Throws on failure so the
  // modal can react; the dashboard also shows the error inline.
  const [entriesDrinksOpen, setEntriesDrinksOpen] = React.useState(false);
  const [syncingEntriesDrinks, setSyncingEntriesDrinks] = React.useState(false);

  const handleGenerateEntriesDrinks = async () => {
    setSyncingEntriesDrinks(true);
    setSyncError(null);
    try {
      const body: Record<string, unknown> = {};
      if (rangeDays > 1) body.days = rangeDays;
      if (rangeDays === 1 && effectiveEnd !== bangkokToday()) body.dates = [effectiveEnd];
      const res = await fetch("/api/loyverse/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Sync failed");
      const fresh = await fetchDashboard(effectiveEnd, rangeDays);
      if (!fresh) throw new Error("Dashboard refresh failed");
      const grouped = groupStoresByLocation(fresh.per_store ?? []).filter((g) => g.location_id);
      const selected =
        selectedStores.length === 0
          ? grouped
          : grouped.filter(
              (s) =>
                selectedStores.includes(s.groupKey) ||
                selectedStores.includes(s.store_id) ||
                selectedStores.includes(s.account_key),
            );
      const persist = await fetch("/api/loyverse/drinks-reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          period_start: dateRange.from,
          period_end: dateRange.to,
          rows: selected.map((s) => ({ shop: s.account_key, entries: s.ticket_count, drinks: s.drinks_sold })),
        }),
      });
      if (!persist.ok) {
        const persistJson = await persist.json().catch(() => ({}));
        throw new Error((persistJson as { error?: string }).error ?? "History save failed");
      }
    } catch (e) {
      setSyncError(e instanceof Error ? e.message : String(e));
      throw e;
    } finally {
      setSyncingEntriesDrinks(false);
    }
  };

  const shopLocations = React.useMemo(() => {
    // When we have data, derive strictly from mapped stores (already filtered to allowed shops)
    // so direction with 2 allowed shops only sees 2 pills, not all 9 from status.accounts
    if (mappedStores.length > 0) {
      return mappedStores.map((s) => ({ id: s.groupKey, name: s.account_key }));
    }
    // Fallback when no data yet: show accounts from status, but they will be filtered by API on next fetch
    const map = new Map<string, string>();
    for (const a of status?.accounts ?? []) map.set(a.key, a.label);
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [mappedStores, status]);

  const perStore: GroupedStore[] = React.useMemo(() => {
    if (selectedStores.length === 0) return mappedStores;
    return mappedStores.filter(
      (s) => selectedStores.includes(s.groupKey) || selectedStores.includes(s.store_id) || selectedStores.includes(s.account_key),
    );
  }, [selectedStores, mappedStores]);

  // Cards are a spatial index: alphabetical keeps every shop in a predictable
  // place. Ranking lives in "Revenue by shop" where comparison is the point.
  // Zero-revenue shops don't earn a card; they collapse into one quiet line.
  const sortedStores = React.useMemo(
    () => [...perStore].sort((a, b) => a.account_key.localeCompare(b.account_key)),
    [perStore],
  );
  const activeStores = React.useMemo(() => sortedStores.filter((s) => s.revenue_total > 0), [sortedStores]);
  const idleStores = React.useMemo(() => sortedStores.filter((s) => s.revenue_total === 0), [sortedStores]);

  // Snapshot-level match keys for the current selection (spans member stores).
  // Null = no selection (match every attached row).
  const selectedMatchKeys = React.useMemo(() => {
    if (selectedStores.length === 0) return null;
    const keys = new Set<string>();
    for (const g of mappedStores) {
      if (selectedStores.includes(g.groupKey) || selectedStores.includes(g.store_id) || selectedStores.includes(g.account_key)) {
        for (const id of g.store_ids) keys.add(id);
        keys.add(g.account_key);
        if (g.location_id) keys.add(g.location_id);
      }
    }
    return keys;
  }, [selectedStores, mappedStores]);

  const allSnapshots = React.useMemo(
    () => (data?.snapshots ?? []) as Array<Record<string, unknown>>,
    [data?.snapshots],
  );
  const hiddenSnapCount = React.useMemo(() => {
    const startStr = data?.date_range.start ?? effectiveEnd;
    const endStr = data?.date_range.end ?? effectiveEnd;
    return allSnapshots.filter((r) => {
      const d = String((r as { date?: string }).date ?? "");
      if (d < startStr || d > endStr) return false;
      return !(r as { location_id?: string | null }).location_id;
    }).length;
  }, [allSnapshots, data?.date_range.start, data?.date_range.end, effectiveEnd]);

  const filteredKpis = React.useMemo(() => {
    const kpis = data?.kpis ?? null;
    if (!kpis) return null;
    // Fast path (identical to before): no filter and nothing hidden.
    if (selectedStores.length === 0 && hiddenSnapCount === 0) return kpis;
    const rev = perStore.reduce((s, r) => s + r.revenue_total, 0);
    const snapshots = allSnapshots;
    const startStr = data?.date_range.start ?? effectiveEnd;
    const endStr = data?.date_range.end ?? effectiveEnd;
    const inSelection = (r: Record<string, unknown>) => {
      // Only attached rows count as shops.
      if (!(r as { location_id?: string | null }).location_id) return false;
      if (!selectedMatchKeys) return true;
      const sid = String((r as { store_id?: string }).store_id ?? "");
      const ak = String((r as { account_key?: string }).account_key ?? "");
      const lid = String((r as { location_id?: string | null }).location_id ?? "");
      return selectedMatchKeys.has(sid) || selectedMatchKeys.has(ak) || (lid !== "" && selectedMatchKeys.has(lid));
    };
    const filteredCurrentSnaps = snapshots.filter((r) => {
      const d = String((r as { date?: string }).date ?? "");
      if (d < startStr || d > endStr) return false;
      return inSelection(r);
    });
    const filteredVat = filteredCurrentSnaps.reduce((a, b) => a + Number((b as unknown as { vat_7?: number }).vat_7 ?? 0), 0);
    const filteredSnacks = perStore.reduce((s, r) => s + r.snacks_sold, 0);
    const filteredDrinks = perStore.reduce((s, r) => s + r.drinks_sold, 0);
    const filteredTickets = perStore.reduce((s, r) => s + r.ticket_count, 0);
    const filteredReceipts = perStore.reduce((s, r) => s + r.receipt_count, 0);
    const prevStart = data?.date_range.prev_start;
    const prevEnd = data?.date_range.prev_end;
    let deltaFiltered: number | null = null;
    if (prevStart && prevEnd) {
      const filteredPrevSnaps = snapshots.filter((r) => {
        const d = String((r as { date?: string }).date ?? "");
        if (d < prevStart || d > prevEnd) return false;
        return inSelection(r);
      });
      const prevRev = filteredPrevSnaps.reduce((s, r) => s + Number((r as { revenue_total?: number }).revenue_total ?? 0), 0);
      if (prevRev > 0) deltaFiltered = ((rev - prevRev) / prevRev) * 100;
    } else {
      deltaFiltered = kpis.delta_vs_week_ago_pct ?? null;
    }

    return {
      revenue_total: rev,
      vat_7: filteredVat || kpis.vat_7 * (perStore.length / Math.max(1, kpis.store_count)),
      ticket_count: filteredTickets,
      receipt_count: filteredReceipts,
      snacks_sold: filteredSnacks,
      drinks_sold: filteredDrinks,
      store_count: perStore.length,
      avg_ticket: filteredTickets > 0 ? rev / filteredTickets : 0,
      delta_vs_week_ago_pct: deltaFiltered,
      delta_vs_prev_period_pct: deltaFiltered,
    } as DashboardKpis;
  }, [perStore, data, effectiveEnd, selectedMatchKeys, selectedStores.length, hiddenSnapCount, allSnapshots]);



  if (status && !status.configured) {
    return (
      <div className="flex flex-col gap-6">
        <Card>
          <CardContent className="py-10 text-center">
            <p className="text-sm text-[var(--fg-3)]">Loyverse is not configured.</p>
            <p className="mt-1 text-xs text-[var(--fg-4)]">Add LOYVERSE_ACCOUNTS in Vercel.</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const lastRun = status?.last_run;
  // Last-sync stamp, shown under the buttons: Bangkok day (the module's day)
  // to decide whether the date is worth printing, Bangkok time to display.
  const lastRunAt = lastRun?.finished_at ? new Date(lastRun.finished_at) : null;
  const lastRunDay = lastRunAt ? toBangkokDate(lastRunAt) : null;
  const lastRunTime = lastRunAt
    ? new Date(lastRunAt.getTime() + 7 * 3600_000).toISOString().slice(11, 16)
    : "";
  const kpi = filteredKpis;
  const snackAmount = perStore.reduce((s, r) => s + r.buckets.snack, 0);
  const merchAmount = perStore.reduce((s, r) => s + r.buckets.goodies, 0);
  const drinksAmount = perStore.reduce((s, r) => s + r.buckets.drinks, 0);
  const ticketAmount = perStore.reduce((s, r) => s + r.buckets.ticket, 0);

  // Chart legend: full weekday + date, printed under the hourly bars instead
  // of floating next to the section title. Scope (all shops / one shop) rides
  // along so the caption is self-contained.
  const hourlyLegendDate = new Date(`${effectiveEnd}T12:00:00Z`).toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const hourlyScope =
    selectedStores.length === 0
      ? "all shops"
      : selectedStores.length === 1
        ? capitalizeShop(shopLocations.find((o) => o.id === selectedStores[0])?.name ?? selectedStores[0])
        : `${selectedStores.length} shops`;

  const dailyChartData = (() => {
    const snaps = (data?.snapshots ?? []) as Array<{ date: string; revenue_total: number; store_id: string; account_key: string; location_id?: string | null }>;
    const byDate = new Map<string, number>();
    for (const s of snaps) {
      if (s.date < dateRange.from || s.date > dateRange.to) continue;
      if (!s.location_id) continue;
      if (selectedMatchKeys && !selectedMatchKeys.has(s.store_id) && !selectedMatchKeys.has(s.account_key) && !selectedMatchKeys.has(s.location_id)) continue;
      byDate.set(s.date, (byDate.get(s.date) ?? 0) + Number(s.revenue_total ?? 0));
    }
    return Array.from(byDate.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, revenue]) => ({ date, revenue }));
  })();

  const toggleShop = (store: GroupedStore) => {
    const isSelected = selectedStores.includes(store.groupKey) || selectedStores.includes(store.store_id) || selectedStores.includes(store.account_key);
    if (isSelected) {
      setSelectedStores((prev) => prev.filter((id) => id !== store.groupKey && id !== store.store_id && id !== store.account_key));
    } else {
      // single select behavior like pills: if All selected, switch to single; if some selected, add
      if (selectedStores.length === 0) setSelectedStores([store.groupKey]);
      else setSelectedStores([...selectedStores, store.groupKey]);
    }
  };

  return (
    <div className="lov flex flex-col gap-6">
      <header className="ui-module-header">
        <nav aria-label="Breadcrumb">
          <ol className="ui-breadcrumb">
            <li>
              <span>Sales</span>
              <span className="ui-breadcrumb-sep" aria-hidden> / </span>
            </li>
            <li>
              <span aria-current="page">
                {activeTab === "analysis" ? "Analysis" : activeTab === "price-check" ? "Price Check" : activeTab === "shifts" ? "Shifts (veille)" : "Dashboard"}
              </span>
            </li>
          </ol>
        </nav>
        <ControlledTabs tabs={tabs} value={activeTab} onChange={setActiveTab} ariaLabel="Sales module" />
      </header>
      {activeTab === "analysis" && <AnalysisPanel key={`ana-${canSync}`} canSync={canSync} />}
      {activeTab === "shifts" && <ShiftsPreview initialDate={bangkokYesterday()} />}
      {activeTab === "price-check" && <PriceCheckPanel key={`pc-${canSync}`} canSync={canSync} />}
      {activeTab === "dashboard" && (<>
      {/* Static action row — deliberately OUTSIDE the sticky bar: the status
          and the sync buttons never pin and never animate, they just scroll
          with the page. Full width: the actions are hard right. The date is
          ALWAYS rendered here (hidden while a shop filter is active — the
          bar's date then covers this exact spot at rest) so the row's
          height never changes. */}
      <div ref={actionRowRef} className="-mb-4 flex flex-wrap items-center gap-2">
        <div className={shopFilterActive ? "invisible" : undefined}>
          <DateNavGroup
            onPrev={() => shiftRange(-1)}
            onNext={() => shiftRange(1)}
            nextDisabled={dateRange.to >= bangkokToday()}
          >
            <DateRangePicker value={dateRange} onChange={(range) => setDateRange(range)} today={bangkokToday()} />
          </DateNavGroup>
        </div>
        {canSync && (
          <Button onClick={handleSync} disabled={syncing || syncingEntriesDrinks} size="default">
            <RefreshCwIcon className={cn("size-3.5", syncing && "animate-spin")} />
            {syncing ? "Syncing…" : "Sync Loyverse"}
          </Button>
        )}
        <div className="ml-auto flex items-center gap-2">
          {lastRun && lastRunAt && (
            /* Quiet status: date only when the sync did not happen today
               (Bangkok day, the module's reference). */
            <span className="whitespace-nowrap text-xs text-[var(--fg-4)]" role="status">
              {lastRun.status === "completed" ? "✓ Mis à jour" : "● Dernière synchro"}
              {lastRunDay === bangkokToday() ? "" : ` le ${lastRunDay}`} {`à ${lastRunTime}`}
            </span>
          )}
          {isOwner && canSync && (
            <Button onClick={() => setEntriesDrinksOpen(true)} disabled={syncing || syncingEntriesDrinks} variant="outline">
              <HistoryIcon className="size-3.5" />
              Entrées & Drinks
            </Button>
          )}
        </div>
      </div>
      {hiddenSnapCount > 0 && (
        <p className="text-xs text-[var(--warn)]">
          {hiddenSnapCount} Loyverse row(s) without an attached shop in this period — hidden here. Attach them in Admin › Locations (Loyverse: account key + store ID).
        </p>
      )}

      {/* Shops bar — the "navbar that shrinks on scroll" pattern, but ONLY
          while a shop filter is active: with All shops it keeps its
          natural place and scrolls away with the page. Direct child of
          the page container (not of the action row above): a sticky
          element can never leave its parent's box, and the action row
          ends too early to keep the bar pinned down the page. The date
          slot is ALWAYS rendered (invisible with All shops, but holding
          its space) so the box and the pills' wrap are identical in
          every state — toggling a filter never re-flows anything. Hugs
          its content (w-fit), parks a little below the topbar when
          sticky, opaque surface when pinned. Padding is constant — the
          stuck transition only paints: zero layout jump. */}
      <motion.div
        ref={filterBarRef}
        style={{
          y: barY,
          opacity: barOpacity,
          // `top` only means something while sticky — a relative bar must
          // never carry it. Sticky while a filter is active OR a release
          // animation is still flying the bar out. `filterBarStuck` keeps
          // the bar sticky through the FIRST deactivation render (the
          // pinned state is still true there), so the release measures a
          // pinned bar instead of teleporting to the natural position.
          ...(shopFilterActive || releasing || filterBarStuck ? { top: FILTER_BAR_TOP } : {}),
        }}
        className={cn(
          // The CSS transition covers the stuck paint only: the transform
          // and opacity are spring-driven and must not be double-animated.
          "z-20 -mx-3 mb-1 w-fit max-w-full rounded-[var(--r-lg)] border border-transparent px-3 py-2 transition-[background-color,border-color,box-shadow] duration-200",
          shopFilterActive || releasing || filterBarStuck ? "sticky" : "relative",
          filterBarStuck && "border-[var(--line)] bg-[var(--surface)] shadow-md",
        )}
      >
        <div ref={barRowRef} className="flex flex-wrap items-center gap-2">
          {/* The date slot — always in the row, hidden (yet holding its
              space) with All shops. Its y and the pills' x below are
              scrubbed by the scroll position: no container hops, no
              layout animations — the pills never re-wrap during the
              morph. self-start pins the slot to the row's top edge
              (items-center would sit it lower whenever the pills wrap to
              a second line); z-10 so the date glides over the pills. */}
          <motion.div
            ref={dateSlotRef}
            style={{ y: dateY }}
            className={cn("relative z-10 self-start", !shopFilterActive && "invisible")}
          >
            <DateNavGroup
              onPrev={() => shiftRange(-1)}
              onNext={() => shiftRange(1)}
              nextDisabled={dateRange.to >= bangkokToday()}
            >
              <DateRangePicker value={dateRange} onChange={(range) => setDateRange(range)} today={bangkokToday()} />
            </DateNavGroup>
          </motion.div>
          {/* flex-1 basis-0 keeps the pills on the date's line at every width
              (they re-wrap internally, never drop below it); the x offset
              fills the date slot at rest so the pills start at the row's
              left edge in every state. */}
          <motion.div style={{ x: pillsX }} className="min-w-0 flex-1">
            <ShopMultiSelect
              options={shopLocations}
              selected={selectedStores}
              onChange={setSelectedStores}
              getLabel={(loc) => capitalizeShop(loc.name)}
            />
          </motion.div>
        </div>
      </motion.div>

      {syncError && <div className="rounded-[var(--r-sm)] border border-[var(--bad-soft)] bg-[var(--bad-soft)] px-3 py-2 text-sm text-[var(--bad)]">{syncError}</div>}
      {error && <div className="rounded-[var(--r-sm)] border border-[var(--bad-soft)] bg-[var(--bad-soft)] px-3 py-2 text-sm text-[var(--bad)]">{error}</div>}

      {loading ? (
        <div aria-busy="true">
          <p role="status" className="mb-3 text-sm text-[var(--fg-3)]">
            Loading sales data…
          </p>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-2">
            {Array.from({ length: 2 }).map((_, i) => (
              <Card key={i} className="animate-pulse">
                <CardContent className="py-6">
                  <div className="h-4 w-20 rounded bg-[var(--line-2)]" />
                  <div className="mt-3 h-6 w-24 rounded bg-[var(--line)]" />
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      ) : kpi ? (
        <div className="ui-kpi-grid">
          <KpiStat
            label="Revenue"
            value={fmtTHB(kpi.revenue_total)}
            hint={`${fmtInt(kpi.ticket_count)} customers`}
          />
          <KpiStat
            label="Avg ticket"
            value={kpi.avg_ticket > 0 ? fmtTHB(kpi.avg_ticket) : "—"}
            hint="per customer"
          />
        </div>
      ) : (
        <Card>
          <CardContent className="py-10 text-center">
            <p className="text-sm text-[var(--fg-4)]">No sales data for this period.</p>
            <p className="mt-1 text-xs text-[var(--fg-4)]">
              Use the Sync button above to fetch the latest numbers.
            </p>
          </CardContent>
        </Card>
      )}

      {!loading && rangeDays === 1 && (
        <section className="flex flex-col gap-3">
          <SectionHeading icon={ClockIcon} title="Hourly sales" />
          <Card>
            <CardContent>
              {hourlyLoading ? (
                <div className="h-[220px] animate-pulse rounded bg-[var(--line-2)]" />
              ) : hourlyData && hourlyData.some((h) => h.revenue > 0) ? (
                <HourlyBarChart
                  data={hourlyData}
                  nowHour={effectiveEnd === bangkokToday() ? bangkokNow().getUTCHours() : undefined}
                />
              ) : (
                <div className="py-8 text-center text-sm text-[var(--fg-4)]">No hourly data</div>
              )}
              {/* Legend of the chart: which day, which shops — attached to the
                  graph it describes, not to the section title above it. */}
              <p className="mt-3 text-center text-[11px] text-[var(--fg-4)]">
                {hourlyLegendDate} · {hourlyScope}
              </p>
            </CardContent>
          </Card>
        </section>
      )}

      {!loading && rangeDays > 1 && (
        <Card className="outline-none focus:outline-none focus-visible:outline-none [&:focus]:outline-none" tabIndex={-1} style={{ outline: "none" }}>
          <CardHeader>
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle>
                {chartView === "day" ? `Revenue per day — ${rangeDays}d` : `Revenue per hour — ${rangeDays}d`}
              </CardTitle>
              <div className="ml-auto flex items-center gap-1 rounded-[var(--r-sm)] bg-[var(--bg-2)] p-1">
                <PillButton active={chartView === "day"} onClick={() => setChartView("day")} className="!py-1">
                  By day
                </PillButton>
                <PillButton active={chartView === "hour"} onClick={() => setChartView("hour")} className="!py-1">
                  By hour
                </PillButton>
              </div>
            </div>
            {chartView === "hour" && (
              <div className="mt-2 flex flex-wrap items-center gap-1">
                <PillButton active={hourlyMode === "avg"} onClick={() => setHourlyMode("avg")} className="!py-1">
                  Daily average
                </PillButton>
                <PillButton active={hourlyMode === "total"} onClick={() => setHourlyMode("total")} className="!py-1">
                  Period total
                </PillButton>
                <span className="text-[11px] text-[var(--fg-4)]">
                  {hourlyMode === "avg"
                    ? "Typical day: cumulative ÷ days — ideal for staffing decisions."
                    : "Cumulative over the whole period — grows with the selected duration."}
                </span>
              </div>
            )}
          </CardHeader>
          <CardContent>
            {chartView === "day" ? (
              <DailyBarChart data={dailyChartData} onSelectDate={(d) => setDateRange({ from: d, to: d })} />
            ) : rangeHourlyLoading ? (
              <div className="h-[220px] animate-pulse rounded bg-[var(--line-2)]" />
            ) : rangeHourlyData && rangeHourlyData.some((h) => h.revenue > 0) ? (
              <HourlyBarChart
                data={
                  hourlyMode === "avg"
                    ? rangeHourlyData.map((h) => ({ hour: h.hour, revenue: h.revenue / rangeDays, count: h.count / rangeDays }))
                    : rangeHourlyData
                }
                avgMode={hourlyMode === "avg"}
              />
            ) : (
              <div className="py-8 text-center text-sm text-[var(--fg-4)]">No hourly data</div>
            )}
          </CardContent>
        </Card>
      )}

      {!loading && perStore.length > 0 && (
        /* One wide panel with three divided zones — a single silhouette that
           cannot be mistaken for the per-shop card grid below. Zones are
           top-aligned inside the shared box: nothing is stretched to its
           neighbour's height, so no card shows a hollow bottom half. */
        <section className="flex flex-col gap-3">
          <SectionHeading icon={PieChartIcon} title="Breakdown" />
          <Card flush>
            {/* "Revenue by shop" only means something with several shops: one
                shop selected (or only one selling) drops the zone and the grid
                falls back to two columns. */}
            <div className={cn("grid grid-cols-1 divide-y divide-[var(--line)] lg:divide-x lg:divide-y-0", perStore.length > 1 ? "lg:grid-cols-3" : "lg:grid-cols-2")}>
            <div className="flex flex-col gap-3 p-4">
              <CardTitle>Revenue mix</CardTitle>
              {/* Quantity + amount + share of revenue per bucket, together —
                  the KPI row above stays headline-only. Surcharge is anecdotal
                  and deliberately not shown as a metric. */}
              <RankedBars
                data={[
                  { label: "Tickets", value: ticketAmount, qty: kpi?.ticket_count },
                  { label: "Drinks", value: drinksAmount, qty: kpi?.drinks_sold },
                  { label: "Animal Food", value: snackAmount, qty: kpi?.snacks_sold },
                  { label: "Goodies", value: merchAmount },
                ]}
              />
            </div>
            <div className="flex flex-col gap-3 p-4">
              <CardTitle>Payment mix</CardTitle>
              {/* Colors are payment-method identities (Reports convention), not
                  decoration; card fees stay out of the metrics by design. */}
              <PaymentDonut
                height={160}
                data={[
                  { label: "Cash", value: perStore.reduce((s, r) => s + r.payments.cash, 0), color: "var(--good)" },
                  { label: "Scan / QR", value: perStore.reduce((s, r) => s + r.payments.scan, 0), color: "var(--info)" },
                  { label: "Card", value: perStore.reduce((s, r) => s + r.payments.credit_card, 0), color: "var(--bronze)" },
                ]}
              />
            </div>
            {perStore.length > 1 && (
              <div className="flex flex-col gap-3 p-4">
                <CardTitle>Revenue by shop</CardTitle>
                {/* Bar + dot pigments are each shop's existing identity color,
                    not a decorative palette (DESIGN.md Meaning Rule). */}
                <RankedBars
                  data={perStore.map((s) => {
                    const pigment = shopColorKeyForOption(s.account_key);
                    const color = pigment ? shopColorVar(pigment) : undefined;
                    return { label: capitalizeShop(s.account_key), value: s.revenue_total, color, dot: color };
                  })}
                />
              </div>
            )}
          </div>
          </Card>
        </section>
      )}

      {!loading && perStore.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center">
            <p className="text-sm text-[var(--fg-3)]">No data for this period.</p>
            {canSync && (
              <Button size="sm" variant="secondary" className="mt-3" onClick={handleSync} disabled={syncing}>
                Sync Loyverse {rangeDays > 1 ? `${rangeDays}d` : effectiveEnd}
              </Button>
            )}
          </CardContent>
        </Card>
      ) : activeStores.length > 1 || idleStores.length > 0 ? (
        <div className="flex flex-col gap-3">
          {/* A single shop makes the whole section noise: no heading, no grid —
              only the quiet "No sales" line survives when there is one. */}
          {activeStores.length > 1 && (
            /* Explicit section label: this grid is the per-shop detail, not
               another composition card — the eye should not have to guess. */
            <SectionHeading
              icon={StoreIcon}
              title="By shop"
              note={`${activeStores.length} with sales`}
            />
          )}
          {activeStores.length > 1 && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
          {activeStores.map((store) => {
            const failingAccount = lastRun?.per_account?.find((a) => a.account_key === store.account_key && a.error);
            const isDegraded = Boolean(failingAccount || store.unmapped.line_items > 0 || store.unmapped.payments > 0);
            const bucketEntries = [
              { label: "Drinks", value: store.buckets.drinks },
              { label: "Tickets", value: store.buckets.ticket },
              { label: "Animal Food", value: store.buckets.snack },
              { label: "Goodies", value: store.buckets.goodies },
            ]
              .filter((b) => b.value > 0)
              .sort((a, b) => b.value - a.value);
            const bucketMax = Math.max(...bucketEntries.map((b) => b.value), 1);
            const isSelected = selectedStores.includes(store.groupKey) || selectedStores.includes(store.store_id) || selectedStores.includes(store.account_key);
            const checkReason = (() => {
              if (failingAccount?.error) return failingAccount.error;
              if (store.unmapped.line_items > 0 || store.unmapped.payments > 0) return `Unmapped: ${store.unmapped.line_items} items · ${store.unmapped.payments} payments`;
              return "Data needs review";
            })();
            return (
              <Card
                key={`${store.groupKey}-${store.date}`}
                flush
                shopName={store.account_key}
                onClick={() => toggleShop(store)}
                className={cn(
                  "group cursor-pointer overflow-hidden p-0 transition-all duration-200 hover:shadow-md hover:-translate-y-0.5 active:scale-[0.99]",
                  isDegraded && "border-[var(--warn)]/40",
                  isSelected && "ring-2 ring-[var(--bronze)] ring-offset-0 border-[var(--bronze)]"
                )}
              >
                <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-3">
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 truncate text-[13px] font-semibold leading-none text-[var(--fg)]" style={{ textTransform: "capitalize" }}>
                      <span className="shop-dot" style={shopColorStyle(shopColorKeyForOption(store.account_key)) ?? undefined} aria-hidden="true" />
                      {store.account_key}
                    </p>
                    {store.store_ids.length > 1 && (
                      <p className="mt-1 text-[11px] text-[var(--fg-4)]">{store.store_ids.length} merged registers</p>
                    )}
                  </div>
                  {isDegraded && (
                    <span title={checkReason} className="inline-flex">
                      <Pill tone="warn" size="sm" dot className="cursor-help" title={checkReason}>
                        Check
                      </Pill>
                    </span>
                  )}
                </div>

                <CardContent className="space-y-3 px-4 pb-4 pt-3">
                  <div className="grid grid-cols-2 gap-0 divide-x divide-[var(--line)] border-b border-[var(--line)]">
                    <div className="px-3 py-2">
                      <p className="text-[10px] font-medium uppercase tracking-wide text-[var(--fg-4)]">Revenue</p>
                      <p className="font-mono text-[13px] font-semibold tabular-nums text-[var(--fg)]">{fmtTHB(store.revenue_total)}</p>
                    </div>
                    <div className="px-3 py-2">
                      <p className="text-[10px] font-medium uppercase tracking-wide text-[var(--fg-4)]">Customers</p>
                      <p className="font-mono text-[13px] font-semibold tabular-nums text-[var(--fg)]">{fmtInt(store.ticket_count)}</p>
                    </div>
                  </div>

                  <div className="space-y-1.5 px-1">
                    <p className="text-[10px] font-medium uppercase tracking-wide text-[var(--fg-4)]">Sales breakdown</p>
                    {bucketEntries.map((b) => (
                      <div key={b.label} className="flex items-center gap-2">
                        <span className="min-w-[84px] shrink-0 text-[11px] text-[var(--fg-3)]">{b.label}</span>
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--line-2)]">
                          <div className="h-full rounded-full" style={{ width: `${(b.value / bucketMax) * 100}%`, background: "var(--accent)" }} />
                        </div>
                        <span className="flex shrink-0 items-baseline justify-end gap-1.5 font-mono text-[11px] tabular-nums">
                          <span className="text-[var(--fg-2)]">{fmtTHB(b.value)}</span>
                          <span className="w-[44px] text-right text-[var(--fg-4)]">{fmtPct(b.value, store.revenue_total)}</span>
                        </span>
                      </div>
                    ))}
                  </div>

                  {/* One compact payments line (non-zero methods only); the
                      full mix lives in the "Payment mix" card above. */}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[var(--line)] px-1 pt-2">
                    {(() => {
                      const parts = [
                        { label: "Cash", value: store.payments.cash },
                        { label: "Scan", value: store.payments.scan },
                        { label: "Card", value: store.payments.credit_card },
                      ].filter((p) => p.value > 0);
                      if (parts.length === 0) {
                        return <span className="text-[11px] text-[var(--fg-4)]">No payments</span>;
                      }
                      return parts.map((p) => (
                        <span key={p.label} className="flex items-baseline gap-1.5 text-[11px]">
                          <span className="text-[var(--fg-4)]">{p.label}</span>
                          <span className="font-mono text-[12px] font-medium tabular-nums text-[var(--fg-2)]">{fmtTHB(p.value)}</span>
                        </span>
                      ));
                    })()}
                  </div>

                  {failingAccount?.error && (
                    <p className="rounded bg-[var(--bad-soft)] px-2 py-1 text-xs text-[var(--bad)]">{failingAccount.error.slice(0, 120)}</p>
                  )}
                </CardContent>
              </Card>
            );
          })}
          </div>
          )}
          {idleStores.length > 0 && (
            <p className="text-xs text-[var(--fg-4)]">
              No sales: {idleStores.map((s) => capitalizeShop(s.account_key)).join(" · ")}
            </p>
          )}
        </div>
      ) : null}
      </>
      )}

      <EntriesDrinksModal
        open={entriesDrinksOpen}
        onClose={() => setEntriesDrinksOpen(false)}
        currentRows={perStore.map((s) => ({ name: capitalizeShop(s.account_key), accountKey: s.account_key, entries: s.ticket_count, drinks: s.drinks_sold }))}
        periodStart={dateRange.from}
        periodEnd={dateRange.to}
        onGenerate={handleGenerateEntriesDrinks}
      />
    </div>
  );
}
