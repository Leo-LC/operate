"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { shopColorKeyForOption, shopColorStyle } from "@/lib/shop-colors";
import { Pill } from "@/components/ui/pill";
import { PillButton } from "@/components/ui/pill-button";
import { KpiStat } from "@/components/ui/kpi-stat";
import { cn } from "@/lib/utils";
import { RefreshCwIcon, ClockIcon, HistoryIcon, BarChart3Icon, LayoutDashboardIcon } from "lucide-react";
import { DateRangePicker, ShopMultiSelect } from "@/components/ui/filters";
import { ControlledTabs, type ControlledTab } from "@/components/ui/module-tabs";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";

function fmtTHB(n: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "THB", maximumFractionDigits: 0 }).format(n);
}
function fmtInt(n: number) {
  return new Intl.NumberFormat("en-US").format(Math.round(n));
}
import { bangkokToday, parseDay, capitalizeShop } from "@/lib/loyverse/dates";
import { groupStoresByLocation, type GroupedStore } from "@/modules/loyverse/lib/group-stores";
import { EntriesDrinksModal } from "./EntriesDrinksModal";
import { AnalysisPanel } from "./AnalysisPanel";

function daysBetween(from: string, to: string): number {
  const a = parseDay(from);
  const b = parseDay(to);
  if (!a || !b) return 1;
  return Math.round((b.getTime() - a.getTime()) / 86400000) + 1;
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

function fmtPct(part: number, total: number) {
  if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0) return "0%";
  return `${((part / total) * 100).toFixed(1)}%`;
}

/**
 * Ranked horizontal bars on the shared `.ui-bar-row` classes and the single
 * accent series — replaces the decorative multi-colour donuts (labels,
 * values and shares are unchanged; no new metric). The DONUT was dropped
 * rather than restyled because its colours were assigned by index and
 * carried no business meaning.
 */
function RankedBars({ data }: { data: { label: string; value: number; sublabel?: string }[] }) {
  const total = data.reduce((s, d) => s + d.value, 0);
  if (total === 0) return <div className="py-6 text-center text-sm text-[var(--fg-4)]">No data</div>;
  const sorted = [...data].filter((d) => d.value > 0).sort((a, b) => b.value - a.value);
  const max = Math.max(...sorted.map((d) => d.value));
  return (
    <div className="flex flex-col gap-2 py-1">
      {sorted.map((d) => (
        <div key={d.label} style={{ display: "flex", alignItems: "center", gap: 10, padding: "4px 0" }}>
          <span className="text-xs text-[var(--fg-3)]" style={{ flex: "0 0 34%", minWidth: 0, whiteSpace: "normal", lineHeight: 1.25 }}>
            {d.label}
          </span>
          <span style={{ flex: 1, height: 8, borderRadius: 999, background: "var(--ui-series-track)", overflow: "hidden", minWidth: 0 }}>
            <span style={{ display: "block", height: "100%", width: `${Math.max(3, (d.value / max) * 100)}%`, borderRadius: 999, background: "var(--ui-series-primary)" }} />
          </span>
          <span className="flex items-center justify-end gap-1.5" style={{ flex: "0 0 auto" }}>
            <span className="font-mono text-xs tabular-nums text-[var(--fg-2)]">{fmtTHB(d.value)}</span>
            <span className="font-mono text-[10px] tabular-nums text-[var(--fg-4)]" style={{ width: 40, textAlign: "right" }}>{fmtPct(d.value, total)}</span>
          </span>
        </div>
      ))}
      {/* sublabels (e.g. surcharge inside card payments) render once, stacked below */}
      {sorted.map((d) =>
        d.sublabel ? (
          <p key={`${d.label}-sub`} className="m-0 text-[10px] leading-none text-[var(--fg-4)]">
            {d.label}: {d.sublabel}
          </p>
        ) : null,
      )}
    </div>
  );
}

function HourlyBarChart({ data, avgMode = false }: { data: { hour: number; revenue: number; count: number }[]; avgMode?: boolean }) {
  const filtered = data.filter((d) => d.hour >= 9 && d.hour <= 21);
  const display = filtered.length ? filtered : data;
  const chartData = display.map((d) => ({ hour: `${d.hour}h`, revenue: d.revenue, count: d.count }));
  return (
    <div className="h-[220px] w-full outline-none [&:focus]:outline-none [&_*:focus]:outline-none" tabIndex={-1} style={{ outline: "none" }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--line-2)" vertical={false} />
          <XAxis dataKey="hour" tick={{ fontSize: 11, fill: "var(--fg-4)" }} axisLine={false} tickLine={false} />
          <YAxis tickFormatter={(v) => fmtTHB(v as number)} tick={{ fontSize: 10, fill: "var(--fg-4)" }} axisLine={false} tickLine={false} width={72} />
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

export function LoyverseDashboard({ canSync = true, isOwner = false }: { canSync?: boolean; isOwner?: boolean }) {
  // "Analysis" est la tab produit/CA détaillée : owner uniquement (direction et
  // les autres rôles ne voient que le dashboard).
  const [activeTab, setActiveTab] = React.useState("dashboard");
  const tabs: ControlledTab[] = React.useMemo(
    () => [
      { value: "dashboard", label: "Dashboard", icon: LayoutDashboardIcon },
      ...(isOwner
        ? [{ value: "analysis", label: "Analysis", icon: BarChart3Icon, visibilityKey: "tab:loyverse.analysis" }]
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
  const [selectedStores, setSelectedStores] = React.useState<string[]>([]);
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
  const kpi = filteredKpis;
  const snackAmount = perStore.reduce((s, r) => s + r.buckets.snack, 0);
  const merchAmount = perStore.reduce((s, r) => s + r.buckets.goodies, 0);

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
              <span aria-current="page">Sales</span>
            </li>
          </ol>
        </nav>
        <div className="ui-module-header-row">
          <h1 className="ui-module-title">Sales</h1>
        </div>
        <ControlledTabs tabs={tabs} value={activeTab} onChange={setActiveTab} ariaLabel="Sales module" />
      </header>
      {activeTab === "analysis" && <AnalysisPanel key={`ana-${canSync}`} canSync={canSync} />}
      {activeTab === "dashboard" && (<>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <DateRangePicker value={dateRange} onChange={(range) => setDateRange(range)} today={bangkokToday()} />
          <div className="ml-auto flex items-center gap-2">
            {lastRun?.finished_at && (
              <span className="whitespace-nowrap text-xs text-[var(--fg-4)]">
                {lastRun.status === "completed" ? "✓" : "●"} {new Date(lastRun.finished_at).toLocaleDateString("en-GB")} {new Date(lastRun.finished_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
              </span>
            )}
            {isOwner && canSync && (
              <Button onClick={() => setEntriesDrinksOpen(true)} disabled={syncing || syncingEntriesDrinks} variant="outline">
                <HistoryIcon className="size-3.5" />
                Entrées & Drinks
              </Button>
            )}
            {canSync && (
              <Button onClick={handleSync} disabled={syncing || syncingEntriesDrinks} size="default">
                <RefreshCwIcon className={cn("size-3.5", syncing && "animate-spin")} />
                {syncing ? "Syncing…" : "Sync"}
              </Button>
            )}
          </div>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <ShopMultiSelect
            options={shopLocations}
            selected={selectedStores}
            onChange={setSelectedStores}
            getLabel={(loc) => capitalizeShop(loc.name)}
          />
        </div>
        {hiddenSnapCount > 0 && (
          <p className="text-xs text-[var(--warn)]">
            {hiddenSnapCount} Loyverse row(s) without an attached shop in this period — hidden here. Attach them in Admin › Locations (Loyverse: account key + store ID).
          </p>
        )}
      </div>

      {syncError && <div className="rounded-[var(--r-sm)] border border-[var(--bad-soft)] bg-[var(--bad-soft)] px-3 py-2 text-sm text-[var(--bad)]">{syncError}</div>}
      {error && <div className="rounded-[var(--r-sm)] border border-[var(--bad-soft)] bg-[var(--bad-soft)] px-3 py-2 text-sm text-[var(--bad)]">{error}</div>}

      {loading ? (
        <div aria-busy="true">
          <p role="status" className="mb-3 text-sm text-[var(--fg-3)]">
            Loading sales data…
          </p>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
            {Array.from({ length: 5 }).map((_, i) => (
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
            label="Customers"
            value={fmtInt(kpi.ticket_count)}
          />
          <KpiStat
            label="Drinks"
            value={fmtInt(kpi.drinks_sold)}
          />
          <KpiStat
            label="Animal Food"
            value={fmtTHB(snackAmount)}
            hint={`${fmtInt(kpi.snacks_sold)} snacks`}
          />
          <KpiStat
            label="Merch"
            value={fmtTHB(merchAmount)}
            hint={`${((merchAmount / Math.max(1, kpi.revenue_total)) * 100).toFixed(1)}% of revenue`}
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
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ClockIcon className="size-4" />
              Hourly sales — {effectiveEnd} {selectedStores.length === 0 ? "(all shops)" : ""}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {hourlyLoading ? (
              <div className="h-[220px] animate-pulse rounded bg-[var(--line-2)]" />
            ) : hourlyData && hourlyData.some((h) => h.revenue > 0) ? (
              <HourlyBarChart data={hourlyData} />
            ) : (
              <div className="py-8 text-center text-sm text-[var(--fg-4)]">No hourly data</div>
            )}
          </CardContent>
        </Card>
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
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle>Sales buckets</CardTitle>
            </CardHeader>
            <CardContent>
              <RankedBars
                data={[
                  { label: "Drinks", value: perStore.reduce((s, r) => s + r.buckets.drinks, 0) },
                  { label: "Ticket", value: perStore.reduce((s, r) => s + r.buckets.ticket, 0) },
                  { label: "Animal Food", value: perStore.reduce((s, r) => s + r.buckets.snack, 0) },
                  { label: "Goodies", value: perStore.reduce((s, r) => s + r.buckets.goodies, 0) },
                  { label: "Surcharge", value: perStore.reduce((s, r) => s + r.buckets.surcharge, 0) },
                ]}
              />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Payment mix</CardTitle>
            </CardHeader>
            <CardContent>
              {(() => {
                const surcharge = perStore.reduce((s, r) => s + r.buckets.surcharge, 0);
                return (
                  <RankedBars
                    data={[
                      { label: "Cash", value: perStore.reduce((s, r) => s + r.payments.cash, 0) },
                      { label: "Scan/QR", value: perStore.reduce((s, r) => s + r.payments.scan, 0) },
                      {
                        label: "Card",
                        value: perStore.reduce((s, r) => s + r.payments.credit_card, 0),
                        sublabel: surcharge > 0 ? `incl. ${fmtTHB(surcharge)} fees` : undefined,
                      },
                    ]}
                  />
                );
              })()}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Revenue by shop</CardTitle>
            </CardHeader>
            <CardContent>
              <RankedBars
                data={perStore
                  .map((s) => ({ label: capitalizeShop(s.account_key), value: s.revenue_total }))}
              />
            </CardContent>
          </Card>
        </div>
      )}

      {!loading && perStore.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center">
            <p className="text-sm text-[var(--fg-3)]">No data for this period.</p>
            {canSync && (
              <Button size="sm" variant="secondary" className="mt-3" onClick={handleSync} disabled={syncing}>
                Sync {rangeDays > 1 ? `${rangeDays}d` : effectiveEnd}
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
          {perStore.map((store) => {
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
                      <p className="text-[10px] font-medium uppercase tracking-wide text-[var(--fg-4)]">Merch</p>
                      <p className="font-mono text-[13px] font-semibold tabular-nums text-[var(--fg)]">{fmtTHB(store.buckets.goodies)}</p>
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

                  <div className="divide-y divide-[var(--line)] border-t border-[var(--line)] px-1">
                    <div className="flex items-center justify-between py-1.5">
                      <span className="text-[11px] text-[var(--fg-4)]">Cash</span>
                      <span className="font-mono text-[12px] font-medium tabular-nums text-[var(--fg-2)]">{fmtTHB(store.payments.cash)}</span>
                    </div>
                    <div className="flex items-center justify-between py-1.5">
                      <span className="text-[11px] text-[var(--fg-4)]">Scan</span>
                      <span className="font-mono text-[12px] font-medium tabular-nums text-[var(--fg-2)]">{fmtTHB(store.payments.scan)}</span>
                    </div>
                    <div className="flex items-center justify-between py-1.5">
                      <span className="text-[11px] text-[var(--fg-4)]">Card</span>
                      <span className="font-mono text-[12px] font-medium tabular-nums text-[var(--fg-2)]">
                        {fmtTHB(store.payments.credit_card)}
                        {store.buckets.surcharge > 0 && (
                          <span className="ml-2 text-[10px] text-[var(--fg-4)]">incl. {fmtTHB(store.buckets.surcharge)} fees</span>
                        )}
                      </span>
                    </div>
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
