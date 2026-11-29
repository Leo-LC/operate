"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCwIcon, VaultIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Pill } from "@/components/ui/pill";
import { PillButton } from "@/components/ui/pill-button";

// ── Helpers ──────────────────────────────────────────────────────────────
function fmtN(n: number) {
  return n.toLocaleString("en-US", { maximumFractionDigits: 0 });
}
function fmtMoney(n: number) {
  return `${n < 0 ? "−" : ""}฿${fmtN(Math.abs(n))}`;
}
/** Axe compact : ฿18k. */
function fmtK(n: number) {
  return `฿${n >= 1000 ? `${Math.round(n / 1000)}k` : fmtN(n)}`;
}
function dateLabel(value: string, withYear = true) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "long",
    ...(withYear ? { year: "numeric" } : {}),
  });
}
function dayShort(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
}
function timeLabel(iso: string) {
  const d = new Date(iso);
  return `${d.getHours()}h${String(d.getMinutes()).padStart(2, "0")}`;
}
function shortShopName(name: string): string {
  return name.replace(/^Capybara Coffee\s*/i, "").trim() || name;
}
function dayShift(value: string, amount: number) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + amount)).toISOString().slice(0, 10);
}

// ── Types mirroring /api/direction/cash-safes ─────────────────────────
interface SeriesPoint {
  date: string;
  amount: number;
  /** Variation vs la vraie saisie précédente (null = première de la fenêtre de requête). */
  delta: number | null;
  toBoss: number;
}
interface ShopSafes {
  locationId: string;
  locationName: string;
  cashSafe: number | null;
  cashSafeDate: string | null;
  lastUpdatedAt: string | null;
  /** Variation du coffre sur la fenêtre (null si < 2 saisies). */
  change: number | null;
  toBossTotal: number;
  series: SeriesPoint[];
}
interface CashSafesData {
  asOf: string;
  days: number;
  total: number;
  shops: ShopSafes[];
}

const WINDOW_OPTIONS = [7, 30, 90] as const;
type WindowDays = (typeof WINDOW_OPTIONS)[number];

const CHART_COLORS = ["var(--accent)", "var(--info)", "var(--purple)", "var(--good)", "var(--warn)", "var(--bronze)", "var(--bad)"];

function LoadingView() {
  return (
    <div className="grid gap-4" aria-label="Chargement du coffre">
      <div className="h-28 animate-pulse rounded-[var(--r-lg)] border border-[var(--line)] bg-[var(--surface-2)]" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="h-40 animate-pulse rounded-[var(--r-lg)] border border-[var(--line)] bg-[var(--surface-2)]" />
        ))}
      </div>
    </div>
  );
}

/** Petite aire d'évolution (une boutique, échelle propre à la boutique). */
function Sparkline({ values, positive }: { values: number[]; positive: boolean }) {
  const W = 120;
  const H = 36;
  const PAD = 3;
  if (values.length < 2) {
    return (
      <svg viewBox={`0 0 ${W} ${H}`} className="h-9 w-full" preserveAspectRatio="none" aria-hidden>
        <line x1={0} x2={W} y1={H / 2} y2={H / 2} stroke="var(--line)" strokeWidth={1} strokeDasharray="3 4" />
      </svg>
    );
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const stepX = W / (values.length - 1);
  const pts = values.map((v, i) => `${(i * stepX).toFixed(1)},${(H - PAD - ((v - min) / span) * (H - PAD * 2)).toFixed(1)}`);
  const line = `M${pts.join(" L")}`;
  const color = positive ? "var(--good)" : "var(--bad)";
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-9 w-full" preserveAspectRatio="none" aria-hidden>
      <path d={`${line} L${W},${H} L0,${H} Z`} fill={color} opacity={0.12} />
      <path d={line} fill="none" stroke={color} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** Une carte par boutique : montant, fraîcheur, mini-courbe, variation. */
function ShopCard({ shop, color, asOf }: { shop: ShopSafes; color: string; asOf: string }) {
  const upToDate = shop.cashSafeDate === asOf;
  const positive = (shop.change ?? 0) >= 0;
  return (
    <div className="dir-panel" style={{ gap: 8 }}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="size-2 shrink-0 rounded-full" style={{ background: color }} aria-hidden />
          <h3 className="truncate text-[13px] font-semibold text-[var(--fg)]">{shortShopName(shop.locationName)}</h3>
        </div>
        {shop.cashSafeDate === null ? (
          <Pill tone="neutral" size="sm">Aucune saisie</Pill>
        ) : upToDate ? (
          <Pill tone="good" size="sm" dot>À jour</Pill>
        ) : (
          <Pill tone="warn" size="sm">Saisie le {dateLabel(shop.cashSafeDate, false)}</Pill>
        )}
      </div>
      <div>
        <span className={`dir-equation-value ${shop.cashSafe === null ? "opacity-40" : ""}`} style={{ fontSize: "clamp(1.4rem, 2.2vw, 1.9rem)" }}>
          {shop.cashSafe === null ? "Non renseigné" : fmtMoney(shop.cashSafe)}
        </span>
        <p className="mt-0.5 text-[11px] text-[var(--fg-4)]">
          {shop.cashSafeDate ? `Coffre au ${dateLabel(shop.cashSafeDate, false)}` : "Aucune saisie de coffre"}
        </p>
      </div>
      <Sparkline values={shop.series.map((p) => p.amount)} positive={positive} />
      <div className="flex items-center justify-between text-[11px]">
        <span className="font-medium" style={{ color: shop.change === null ? "var(--fg-4)" : positive ? "var(--good)" : "var(--bad)" }}>
          {shop.change === null ? "—" : `${positive ? "+" : "−"}${fmtMoney(shop.change).replace("฿", "฿")} sur la période`}
        </span>
        {shop.toBossTotal > 0 && <span className="text-[var(--fg-4)]">→ Boss {fmtMoney(shop.toBossTotal)}</span>}
      </div>
    </div>
  );
}

/** Évolution multi-boutiques — échelle partagée, axe par jour calendaire. */
function EvolutionChart({ shops, asOf, days }: { shops: ShopSafes[]; asOf: string; days: number }) {
  const W = 640;
  const H = 240;
  const PAD_L = 56;
  const PAD_R = 16;
  const PAD_T = 14;
  const PAD_B = 28;
  const plotW = W - PAD_L - PAD_R;
  const plotH = H - PAD_T - PAD_B;

  const dates = useMemo(() => {
    const out: string[] = [];
    for (let i = 0; i < days; i++) out.push(dayShift(asOf, -(days - 1 - i)));
    return out;
  }, [asOf, days]);
  const index = useMemo(() => new Map(dates.map((d, i) => [d, i])), [dates]);

  const allAmounts = shops.flatMap((s) => s.series.map((p) => p.amount));
  if (allAmounts.length === 0 || dates.length < 2) return null;
  const rawMin = Math.min(...allAmounts);
  const rawMax = Math.max(...allAmounts);
  const pad = (rawMax - rawMin || Math.max(rawMax, 1)) * 0.12;
  const yMin = Math.max(0, rawMin - pad);
  const yMax = rawMax + pad;
  const ySpan = yMax - yMin || 1;
  const x = (date: string) => PAD_L + ((index.get(date) ?? 0) / (dates.length - 1)) * plotW;
  const y = (amount: number) => PAD_T + plotH - ((amount - yMin) / ySpan) * plotH;

  const yTicks = [0, 1, 2, 3].map((i) => yMin + (ySpan * i) / 3);
  // Ticks d'axe ~4 : début, deux intermédiaires, fin.
  const xTickIdx = [0, Math.floor((dates.length - 1) / 3), Math.floor(((dates.length - 1) * 2) / 3), dates.length - 1]
    .filter((v, i, arr) => arr.indexOf(v) === i);

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Évolution du coffre par boutique">
        {yTicks.map((t) => (
          <g key={t}>
            <line x1={PAD_L} x2={W - PAD_R} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeWidth={1} strokeDasharray={t === yMin ? undefined : "3 5"} />
            <text x={PAD_L - 8} y={y(t) + 3} textAnchor="end" fontSize={9.5} fill="var(--fg-4)">{fmtK(t)}</text>
          </g>
        ))}
        {xTickIdx.map((i) => (
          <text key={dates[i]} x={x(dates[i])} y={H - 8} textAnchor={i === 0 ? "start" : i === dates.length - 1 ? "end" : "middle"} fontSize={9.5} fill="var(--fg-4)">
            {dayShort(dates[i])}
          </text>
        ))}
        {shops.map((shop, shopIdx) => {
          const color = CHART_COLORS[shopIdx % CHART_COLORS.length];
          const pts = shop.series.filter((p) => index.has(p.date));
          if (pts.length === 0) return null;
          const line = pts.map((p) => `${x(p.date).toFixed(1)},${y(p.amount).toFixed(1)}`).join(" ");
          return (
            <g key={shop.locationId}>
              <polyline points={line} fill="none" stroke={color} strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" />
              {pts.map((p) => (
                <circle key={p.date} cx={x(p.date)} cy={y(p.amount)} r={2.2} fill={color} opacity={p.date === shop.cashSafeDate ? 1 : 0.55}>
                  <title>{`${shortShopName(shop.locationName)} — ${dayShort(p.date)} : ${fmtMoney(p.amount)}${p.delta !== null ? ` (${p.delta >= 0 ? "+" : "−"}${fmtMoney(p.delta)})` : ""}`}</title>
                </circle>
              ))}
            </g>
          );
        })}
      </svg>
      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1.5">
        {shops.map((shop, shopIdx) => (
          <span key={shop.locationId} className="inline-flex items-center gap-1.5 text-[11px] text-[var(--fg-3)]">
            <span className="size-1.5 rounded-full" style={{ background: CHART_COLORS[shopIdx % CHART_COLORS.length] }} aria-hidden />
            {shortShopName(shop.locationName)}
          </span>
        ))}
      </div>
    </div>
  );
}

// ── Tab Coffre ────────────────────────────────────────────────────────
export function DirectionCashSafes() {
  const [days, setDays] = useState<WindowDays>(30);
  const [data, setData] = useState<CashSafesData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (windowDays: WindowDays, signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/direction/cash-safes?days=${windowDays}`, { cache: "no-store", signal });
      if (!res.ok) {
        throw new Error(res.status === 403 ? "Vous n’avez pas accès à ces chiffres." : "Impossible de charger le coffre.");
      }
      setData((await res.json()) as CashSafesData);
    } catch (loadError) {
      if ((loadError as Error).name !== "AbortError") {
        setError(loadError instanceof Error ? loadError.message : "Impossible de charger le coffre.");
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(days, controller.signal);
    return () => controller.abort();
  }, [days, load]);

  if (loading && !data) return <LoadingView />;
  if (!data && error) {
    return (
      <Card className="gap-3 border-[var(--bad)] bg-[var(--bad-soft)]">
        <CardTitle>Le coffre n’est pas disponible</CardTitle>
        <CardDescription className="text-[var(--bad)]">{error}</CardDescription>
        <Button variant="secondary" className="w-fit" onClick={() => void load(days)}>Réessayer</Button>
      </Card>
    );
  }
  if (!data) return <div className="dir-empty">Pas de données</div>;

  const upToDateCount = data.shops.filter((s) => s.cashSafeDate === data.asOf).length;
  const lastUpdate = data.shops.reduce<string | null>(
    (max, s) => (s.lastUpdatedAt && (!max || s.lastUpdatedAt > max) ? s.lastUpdatedAt : max),
    null,
  );

  // Mouvements : vraies saisies qui changent le coffre (variation ou envoie au boss).
  const movements = data.shops
    .flatMap((shop) =>
      shop.series
        .filter((p) => (p.delta !== null && p.delta !== 0) || p.toBoss > 0)
        .map((p) => ({ shop, point: p })),
    )
    .sort((a, b) => b.point.date.localeCompare(a.point.date))
    .slice(0, 12);

  return (
    <div className="dir-stack">
      {/* Fenêtre + actualiser — sélecteurs nus, sans labels */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-1">
          {WINDOW_OPTIONS.map((option) => (
            <PillButton key={option} active={days === option} onClick={() => setDays(option)}>
              {option} jours
            </PillButton>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Button variant="secondary" onClick={() => void load(days)} disabled={loading}>
            <RefreshCwIcon className={loading ? "animate-spin" : ""} />
            Actualiser
          </Button>
        </div>
      </div>

      {/* Total coffre */}
      <div className="dir-panel dir-kpi-outcome" style={{ gap: 6 }}>
        <div className="flex items-center gap-2">
          <VaultIcon className="size-4 text-[var(--accent)]" aria-hidden />
          <h3 className="dir-panel-title">Total coffre</h3>
        </div>
        <span className="dir-equation-value" data-large="true">{fmtMoney(data.total)}</span>
        <span className="dir-equation-sub">
          {data.shops.length} boutiques · {upToDateCount} à jour au {dateLabel(data.asOf, false)}
          {lastUpdate ? ` · dernière mise à jour le ${dateLabel(lastUpdate.slice(0, 10), false)} à ${timeLabel(lastUpdate)}` : ""}
        </span>
      </div>

      {/* Une carte par boutique */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {data.shops.map((shop, idx) => (
          <ShopCard key={shop.locationId} shop={shop} color={CHART_COLORS[idx % CHART_COLORS.length]} asOf={data.asOf} />
        ))}
      </div>

      {/* Évolution */}
      <div className="dir-panel">
        <h3 className="dir-panel-title">Évolution du coffre</h3>
        <EvolutionChart shops={data.shops} asOf={data.asOf} days={data.days} />
      </div>

      {/* Derniers mouvements */}
      <div className="dir-panel">
        <h3 className="dir-panel-title">Derniers mouvements</h3>
        <div className="ui-table-scroll">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[var(--line)] text-left text-xs text-[var(--fg-4)]">
                <th className="py-2 font-medium">Date</th>
                <th className="py-2 font-medium">Boutique</th>
                <th className="py-2 text-right font-medium">Variation</th>
                <th className="py-2 text-right font-medium">→ Boss</th>
                <th className="py-2 text-right font-medium">Coffre après</th>
              </tr>
            </thead>
            <tbody>
              {movements.map(({ shop, point }) => (
                <tr key={`${shop.locationId}-${point.date}`} className="border-b border-[var(--line-2)] last:border-0">
                  <td className="py-2.5 whitespace-nowrap text-[12px] text-[var(--fg-2)]">{dateLabel(point.date, false)}</td>
                  <td className="py-2.5 text-[12px] font-medium">{shortShopName(shop.locationName)}</td>
                  <td className="py-2.5 text-right font-mono text-[12px] font-semibold tabular-nums" style={{ color: (point.delta ?? 0) >= 0 ? "var(--good)" : "var(--bad)" }}>
                    {point.delta === null ? "—" : `${point.delta >= 0 ? "+" : "−"}${fmtMoney(point.delta)}`}
                  </td>
                  <td className="py-2.5 text-right font-mono text-[12px] tabular-nums text-[var(--fg-3)]">{point.toBoss > 0 ? fmtMoney(point.toBoss) : "—"}</td>
                  <td className="py-2.5 text-right font-mono text-[12px] font-semibold tabular-nums">{fmtMoney(point.amount)}</td>
                </tr>
              ))}
              {movements.length === 0 && (
                <tr><td colSpan={5} className="py-6 text-center text-[13px] text-[var(--fg-3)]">Aucun mouvement sur la période.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
