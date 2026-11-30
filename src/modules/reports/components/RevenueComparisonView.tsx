"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangleIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  InfoIcon,
  PencilLineIcon,
  SaveIcon,
  XIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { KpiStat } from "@/components/ui/kpi-stat";
import { Pill } from "@/components/ui/pill";
import { bangkokToday } from "@/components/ui/filters";
import { toast } from "sonner";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

interface MonthComparison {
  month: number;
  current: number;
  prev: number;
  delta: number;
  deltaPct: number | null;
}

interface ShopComparison {
  locationId: string;
  locationName: string;
  current: number;
  prev: number;
  prevFromInput: boolean;
  delta: number;
  deltaPct: number | null;
}

interface RevenueComparisonData {
  year: number;
  prevYear: number;
  focusMonth: number;
  locations: { id: string; name: string }[];
  byMonth: MonthComparison[];
  byShopFocus: ShopComparison[];
  inputs: { location_id: string; month: number; amount: number }[];
  totals: {
    currentMonth: MonthComparison;
    ytd: { current: number; prev: number; delta: number; deltaPct: number | null };
    currentYearTotal: number;
    prevYearTotal: number;
  };
  inputStatus: { monthsWithPrevData: number[] };
  canEdit: boolean;
}

function money(value: number) {
  const absolute = Math.abs(value).toLocaleString("en-US", { maximumFractionDigits: 0 });
  return `${value < 0 ? "−" : ""}฿${absolute}`;
}

function deltaParts(current: number, prev: number): { text: string; dir: "up" | "down" | "neutral" } {
  if (prev <= 0) return { text: "—", dir: "neutral" };
  const pct = ((current - prev) / prev) * 100;
  const dir = pct > 0.05 ? "up" : pct < -0.05 ? "down" : "neutral";
  const arrow = dir === "up" ? "▲" : dir === "down" ? "▼" : "–";
  return { text: `${arrow} ${Math.abs(pct).toFixed(1)}%`, dir };
}

const DELTA_COLOR: Record<"up" | "down" | "neutral", string> = {
  up: "var(--good)",
  down: "var(--bad)",
  neutral: "var(--fg-4)",
};

const tableStyle: React.CSSProperties = { width: "100%", borderCollapse: "collapse", fontSize: 12 };
const thStyle: React.CSSProperties = { padding: "8px 12px", color: "var(--fg-4)", fontWeight: 500, textAlign: "right", background: "var(--bg-2)", whiteSpace: "nowrap" };
const thLeft: React.CSSProperties = { ...thStyle, textAlign: "left" };
const tdLeft: React.CSSProperties = { padding: "8px 12px", whiteSpace: "nowrap" };
const tdNumber: React.CSSProperties = { padding: "8px 12px", textAlign: "right", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", fontFamily: "var(--font-mono)" };

function deltaCell(current: number, prev: number) {
  const parts = deltaParts(current, prev);
  return <span style={{ color: DELTA_COLOR[parts.dir], fontVariantNumeric: "tabular-nums" }}>{parts.text}</span>;
}

/**
 * Where a calendar month sits relative to today (Bangkok time). The API has no
 * partial-month awareness: it aggregates the rows that exist, so a month that
 * has not started yet is simply 0. The view must not read that 0 as a real
 * revenue collapse — future months are rendered as "—", and the current month
 * is labelled as in progress because its prior-year reference is a full month.
 */
function monthState(year: number, month: number): "past" | "current" | "future" {
  const [todayYear, todayMonth] = bangkokToday().split("-").map(Number);
  if (year !== todayYear) return year < todayYear ? "past" : "future";
  if (month < todayMonth) return "past";
  if (month === todayMonth) return "current";
  return "future";
}

function todayLabel(): string {
  return new Date(`${bangkokToday()}T00:00:00`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
  });
}

// Cache module (clé year:month) : la vue est démontée à chaque changement
// d'onglet — re-entrée instantanée, revalidation en arrière-plan. La sauvegarde
// inline repasse par load(), qui rafraîchit le cache.
let revenueComparisonCache: { key: string; data: RevenueComparisonData } | null = null;

export function RevenueComparisonView() {
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [focusMonth, setFocusMonth] = useState(() => new Date().getMonth() + 1);
  const [data, setData] = useState<RevenueComparisonData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  const load = useCallback(async (y: number, m: number) => {
    const key = `${y}:${m}`;
    const cached = revenueComparisonCache?.key === key ? revenueComparisonCache.data : null;
    if (cached) {
      setData(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const response = await fetch(`/api/reports/revenue-comparison?year=${y}&month=${m}`);
      const json = await response.json();
      if (!response.ok) throw new Error(json.error ?? "Unable to load comparison");
      const payload = json as RevenueComparisonData;
      revenueComparisonCache = { key, data: payload };
      setData(payload);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load comparison");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(year, focusMonth); }, [load, year, focusMonth]);

  function startEditing() {
    if (!data) return;
    const next: Record<string, string> = {};
    for (const input of data.inputs) {
      next[`${input.location_id}:${input.month}`] = String(input.amount);
    }
    setDrafts(next);
    setEditing(true);
  }

  async function saveEdits() {
    if (!data) return;
    setSaving(true);
    const rows: { location_id: string; month: number; amount: number }[] = [];
    for (const loc of data.locations) {
      for (let month = 1; month <= 12; month++) {
        const raw = drafts[`${loc.id}:${month}`] ?? "";
        const amount = parseFloat(raw);
        rows.push({ location_id: loc.id, month, amount: Number.isFinite(amount) ? amount : 0 });
      }
    }
    try {
      const response = await fetch("/api/reports/revenue-comparison", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ year: data.prevYear, rows }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Save failed");
      toast.success(`Saved ${result.saved} entries for ${data.prevYear}`);
      setEditing(false);
      await load(year, focusMonth);
    } catch (saveError) {
      toast.error(saveError instanceof Error ? saveError.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  const editTargetYear = data ? data.prevYear : year - 1;
  const focusState = monthState(year, focusMonth);
  const focusFuture = focusState === "future";
  const focusCurrent = focusState === "current";
  const today = todayLabel();

  // The cumulative is Jan→focus month on BOTH sides (not a full prior year).
  // Prior-year values come from monthly inputs only, so coverage is partial and
  // must be stated rather than implied.
  const ytdMonths = Array.from({ length: focusMonth }, (_, i) => i + 1);
  const rangeShort = `${MONTHS[0]}–${MONTHS[focusMonth - 1]}`;
  const totalShops = data?.locations.length ?? 0;
  const coveredShops = data
    ? data.locations.filter((loc) =>
        data.inputs.some((input) => input.location_id === loc.id && input.month <= focusMonth && input.amount > 0)
      ).length
    : 0;
  const fullCoveredShops = data
    ? data.locations.filter((loc) =>
        ytdMonths.every((month) =>
          data.inputs.some((input) => input.location_id === loc.id && input.month === month && input.amount > 0)
        )
      ).length
    : 0;

  const selectorStyle: React.CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    gap: 4,
    height: 32,
    padding: "0 6px",
    borderRadius: "var(--r-sm)",
    border: "1px solid var(--line)",
    background: "var(--bg)",
    fontSize: 13,
    color: "var(--fg)",
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--s-5)" }}>
      {/* Controls */}
      <div className="ui-toolbar">
        <div className="ui-filter-rows">
          <div className="ui-filter-row">
            <span className="ui-filter-label" id="rep-revenue-period-label">Period</span>
            <div className="ui-filter-control" role="group" aria-labelledby="rep-revenue-period-label">
              <div style={selectorStyle}>
                <button type="button" onClick={() => setYear((v) => v - 1)} disabled={editing} aria-label="Previous year" style={{ ...iconBtnStyle, opacity: editing ? 0.4 : 1 }}>
                  <ChevronLeftIcon size={14} />
                </button>
                <strong className="mono" style={{ minWidth: 52, textAlign: "center" }}>{year}</strong>
                <button type="button" onClick={() => setYear((v) => v + 1)} disabled={editing} aria-label="Next year" style={{ ...iconBtnStyle, opacity: editing ? 0.4 : 1 }}>
                  <ChevronRightIcon size={14} />
                </button>
              </div>
              <select
                value={focusMonth}
                disabled={editing}
                aria-label="Month"
                onChange={(e) => setFocusMonth(Number(e.target.value))}
                style={{ height: 32, borderRadius: "var(--r-sm)", border: "1px solid var(--line)", background: "var(--bg)", fontSize: 13, color: "var(--fg)", padding: "0 8px" }}
              >
                {MONTHS.map((name, i) => (
                  <option key={name} value={i + 1}>{name}</option>
                ))}
              </select>
            </div>
          </div>
        </div>
        <div className="ui-toolbar-actions">
          {data?.canEdit && !editing && (
            <Button size="sm" variant="outline" onClick={startEditing}>
              <PencilLineIcon size={13} />Edit {data.prevYear} data
            </Button>
          )}
          {editing && (
            <>
              <Button size="sm" variant="outline" onClick={() => setEditing(false)} disabled={saving}>
                <XIcon size={13} />Cancel
              </Button>
              <Button size="sm" onClick={() => void saveEdits()} disabled={saving}>
                <SaveIcon size={13} />{saving ? "Saving…" : `Save ${editTargetYear}`}
              </Button>
            </>
          )}
        </div>
      </div>

      {loading && <Card style={{ alignItems: "center", padding: 64, color: "var(--fg-4)" }}>Loading comparison…</Card>}
      {!loading && error && (
        <Card style={{ borderColor: "var(--bad)", background: "var(--bad-soft)", gap: 8 }}>
          <strong style={{ display: "flex", alignItems: "center", gap: 8 }}><AlertTriangleIcon size={15} />Comparison unavailable</strong>
          <span style={{ color: "var(--fg-3)" }}>{error}</span>
        </Card>
      )}

      {!loading && !error && data && (
        <>
          {/* Cartes — termes simples */}
          <div className="ui-kpi-grid">
            <KpiStat
              label={`Ce mois · ${MONTH_LONG[focusMonth - 1]} ${year}`}
              value={focusFuture ? "—" : money(data.totals.currentMonth.current)}
              comparison={
                focusFuture ? (
                  <span className="ui-kpi-delta" data-dir="neutral">—</span>
                ) : (
                  <span className="ui-kpi-delta" data-dir={deltaParts(data.totals.currentMonth.current, data.totals.currentMonth.prev).dir}>
                    {deltaParts(data.totals.currentMonth.current, data.totals.currentMonth.prev).text}
                  </span>
                )
              }
              hint={
                focusFuture
                  ? "Upcoming month — no data"
                  : focusCurrent
                    ? `${data.prevYear} full: ${money(data.totals.currentMonth.prev)} · month in progress`
                    : `Same month ${data.prevYear}: ${money(data.totals.currentMonth.prev)}`
              }
            />
            <KpiStat
              label={`Year to date · ${year}`}
              value={money(data.totals.ytd.current)}
              comparison={
                <span className="ui-kpi-delta" data-dir={deltaParts(data.totals.ytd.current, data.totals.ytd.prev).dir}>
                  {deltaParts(data.totals.ytd.current, data.totals.ytd.prev).text}
                </span>
              }
              hint={`Cumulative ${rangeShort} ${data.prevYear}: ${money(data.totals.ytd.prev)}${totalShops ? ` · ${coveredShops}/${totalShops} shops` : ""}${focusFuture ? " · upcoming months at 0" : focusCurrent ? " · partial running month" : ""}`}
            />
            <KpiStat
              label={`Full year · ${data.prevYear}`}
              value={money(data.totals.prevYearTotal)}
              hint={`Current year ${year}: ${money(data.totals.currentYearTotal)}`}
            />
          </div>

          {/* Period honesty: the API aggregates existing rows only, so a month
              that has not started is 0, and the running month is compared with
              a full prior-year month. Numbers are unchanged. */}
          {(focusCurrent || focusFuture) && (
            <p className="ui-note">
              <InfoIcon size={15} aria-hidden />
              <span>
                {focusFuture
                  ? `${MONTH_LONG[focusMonth - 1]} ${year} has not started: future months read “—” instead of ฿0. The cumulative covers ${rangeShort} on both sides, but the future months are empty in ${year} while ${data.prevYear} is complete. ${data.prevYear} figures exist for ${coveredShops} of ${totalShops} shops (${fullCoveredShops} with all ${focusMonth} months), so the all-shops cumulative is not like-for-like.`
                  : `${MONTH_LONG[focusMonth - 1]} ${year} is still in progress (today: ${today}). It is compared with the full ${MONTH_LONG[focusMonth - 1]} ${data.prevYear} month. The cumulative covers ${rangeShort} on both sides: ${MONTH_LONG[focusMonth - 1]} ${year} is partial, while ${MONTH_LONG[focusMonth - 1]} ${data.prevYear} is complete. ${data.prevYear} figures exist for ${coveredShops} of ${totalShops} shops (${fullCoveredShops} with all ${focusMonth} months), so the all-shops cumulative is not like-for-like.`}
              </span>
            </p>
          )}

          {/* Missing prev-year data hint */}
          {data.inputStatus.monthsWithPrevData.length < 12 && (
            <p className="ui-note" data-tone="warn">
              <AlertTriangleIcon size={15} aria-hidden />
              <span>
                No {data.prevYear} revenue entered for: {MONTHS.filter((_, i) => !data.inputStatus.monthsWithPrevData.includes(i + 1)).join(", ") || "—"}.
                {data.canEdit && <> Use “Edit {data.prevYear} data” to add monthly figures.</>}
              </span>
            </p>
          )}

          {!editing && (
            <>
              {/* Tableau 12 mois — tous shops */}
              <Card flush>
                <div style={{ padding: "var(--s-4) var(--s-5)", borderBottom: "1px solid var(--line)", display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12 }}>
                  <strong>Ensemble · {MONTHS[focusMonth - 1]} en surbrillance</strong>
                  <span style={{ fontSize: 11, color: "var(--fg-4)" }}>Upcoming months shown as “—”</span>
                </div>
                <div className="ui-table-scroll">
                  <table style={tableStyle}>
                    <thead>
                      <tr>
                        <th style={thLeft}>Mois</th>
                        <th style={thStyle}>{year}</th>
                        <th style={thStyle}>{data.prevYear}</th>
                        <th style={thStyle}>Gap</th>
                        <th style={thStyle}>Change</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.byMonth.map((row) => {
                        const isFocus = row.month === focusMonth;
                        const state = monthState(year, row.month);
                        const future = state === "future";
                        const comparable = !future && row.prev > 0;
                        return (
                          <tr key={row.month} className={isFocus ? "ui-row-active" : undefined} style={{ borderTop: "1px solid var(--line)" }}>
                            <td style={{ ...tdLeft, fontWeight: isFocus ? 650 : 400 }}>
                              {MONTHS[row.month - 1]}
                              {future && <Pill size="sm" style={{ marginLeft: 8 }}>upcoming</Pill>}
                              {state === "current" && <Pill size="sm" tone="warn" style={{ marginLeft: 8 }}>in progress</Pill>}
                            </td>
                            <td style={{ ...tdNumber, color: future ? "var(--fg-4)" : undefined }}>{future ? "—" : money(row.current)}</td>
                            <td style={{ ...tdNumber, color: row.prev > 0 ? "var(--fg)" : "var(--fg-4)" }}>{row.prev > 0 ? money(row.prev) : "—"}</td>
                            <td style={tdNumber}>{comparable ? money(row.delta) : "—"}</td>
                            <td style={tdNumber}>{comparable ? deltaCell(row.current, row.prev) : <span style={{ color: "var(--fg-4)" }}>—</span>}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>

              {/* Par boutique — mois sélectionné */}
              <Card flush>
                <div style={{ padding: "var(--s-4) var(--s-5)", borderBottom: "1px solid var(--line)", display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12 }}>
                  <strong>Par boutique · {MONTH_LONG[focusMonth - 1]} {year}</strong>
                  {focusFuture && <Pill size="sm">upcoming</Pill>}
                  {focusCurrent && <Pill size="sm" tone="warn">in progress</Pill>}
                </div>
                <div className="ui-table-scroll">
                  <table style={tableStyle}>
                    <thead>
                      <tr>
                        <th style={thLeft}>Boutique</th>
                        <th style={thStyle}>{year}</th>
                        <th style={thStyle}>{data.prevYear}</th>
                        <th style={thStyle}>Gap</th>
                        <th style={thStyle}>Change</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.byShopFocus.map((shop) => {
                        const hasPrev = shop.prev > 0 || shop.prevFromInput;
                        const comparable = !focusFuture && hasPrev;
                        return (
                          <tr key={shop.locationId} style={{ borderTop: "1px solid var(--line)" }}>
                            <td style={tdLeft}>{shop.locationName}</td>
                            <td style={{ ...tdNumber, color: focusFuture ? "var(--fg-4)" : undefined }}>{focusFuture ? "—" : money(shop.current)}</td>
                            <td style={{ ...tdNumber, color: hasPrev ? "var(--fg)" : "var(--fg-4)" }}>{hasPrev ? money(shop.prev) : "—"}</td>
                            <td style={tdNumber}>{comparable ? money(shop.delta) : "—"}</td>
                            <td style={tdNumber}>{comparable ? deltaCell(shop.current, shop.prev) : <span style={{ color: "var(--fg-4)" }}>—</span>}</td>
                          </tr>
                        );
                      })}
                      <tr style={{ borderTop: "2px solid var(--line)", fontWeight: 650 }}>
                        <td style={tdLeft}><strong>Total</strong></td>
                        <td style={{ ...tdNumber, fontWeight: 650 }}>{focusFuture ? "—" : money(data.byShopFocus.reduce((s, shop) => s + shop.current, 0))}</td>
                        <td style={{ ...tdNumber, fontWeight: 650 }}>{money(data.byShopFocus.reduce((s, shop) => s + shop.prev, 0))}</td>
                        <td style={{ ...tdNumber, fontWeight: 650 }}>{focusFuture ? "—" : money(data.byShopFocus.reduce((s, shop) => s + shop.delta, 0))}</td>
                        <td style={tdNumber}>
                          {focusFuture
                            ? <span style={{ color: "var(--fg-4)" }}>—</span>
                            : <strong>{deltaCell(data.byShopFocus.reduce((s, shop) => s + shop.current, 0), data.byShopFocus.reduce((s, shop) => s + shop.prev, 0))}</strong>}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </Card>
            </>
          )}

          {/* Inline edit grid */}
          {editing && (
            <Card flush>
              <div style={{ padding: "var(--s-4) var(--s-5)", borderBottom: "1px solid var(--line)", display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12 }}>
                <strong>Enter monthly revenue · {editTargetYear}</strong>
                <span style={{ fontSize: 11, color: "var(--fg-4)" }}>One number per shop per month. Leave empty for no data.</span>
              </div>
              <div className="ui-table-scroll">
                <table style={tableStyle}>
                  <thead>
                    <tr>
                      <th style={thLeft}>Shop</th>
                      {MONTHS.map((name) => (
                        <th key={name} style={thStyle}>{name}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.locations.map((loc) => (
                      <tr key={loc.id} style={{ borderTop: "1px solid var(--line)" }}>
                        <td style={tdLeft}>{loc.name}</td>
                        {MONTHS.map((_, i) => {
                          const key = `${loc.id}:${i + 1}`;
                          return (
                            <td key={key} style={{ padding: "6px 8px" }}>
                              <input
                                type="number"
                                min={0}
                                step="0.01"
                                inputMode="decimal"
                                placeholder="—"
                                value={drafts[key] ?? ""}
                                onChange={(e) => setDrafts((prev) => ({ ...prev, [key]: e.target.value }))}
                                style={{
                                  width: 90,
                                  height: 28,
                                  borderRadius: "var(--r-sm)",
                                  border: "1px solid var(--line)",
                                  background: "var(--bg)",
                                  color: "var(--fg)",
                                  fontSize: 12,
                                  fontVariantNumeric: "tabular-nums",
                                  padding: "0 6px",
                                  textAlign: "right",
                                }}
                              />
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

const iconBtnStyle: React.CSSProperties = {
  width: 26,
  height: 26,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  borderRadius: "var(--r-sm)",
  border: "none",
  background: "transparent",
  color: "var(--fg-3)",
  cursor: "pointer",
};
