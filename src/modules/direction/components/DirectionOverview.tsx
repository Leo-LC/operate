"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCwIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { DateRangePicker, ShopMultiSelect, bangkokYesterday, reconcileShopMulti } from "@/components/ui/filters";
import { useDirectionPeriod, useDirectionShops } from "@/modules/direction/lib/useDirectionPeriod";
import { shopColorKeyForOption, shopColorStyle } from "@/lib/shop-colors";

// ── Helpers ──────────────────────────────────────────────────────────────
function fmtN(n: number) {
  return n.toLocaleString("en-US", { maximumFractionDigits: 0 });
}
function fmtMoney(n: number) {
  return `${n < 0 ? "−" : ""}฿${fmtN(Math.abs(n))}`;
}
function dateLabel(value: string, withYear = true) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "long",
    ...(withYear ? { year: "numeric" } : {}),
  });
}
/** "2026-11-29T02:41:00Z" → "9h41" (heure locale du navigateur). */
function timeLabel(iso: string) {
  const d = new Date(iso);
  return `${d.getHours()}h${String(d.getMinutes()).padStart(2, "0")}`;
}
function shortShopName(name: string): string {
  return name.replace(/^Capybara Coffee\s*/i, "").trim() || name;
}

// ── Types mirroring /api/reports/accounting ───────────────────────────
interface ShopAgg {
  locationId: string;
  locationName: string;
  revenue: number;
  expenses: number;
  hrCosts: number;
  netProfit: number;
  margin: number;
  drinks: number;
  tickets: number;
  snacks: number;
  goodies: number;
  surcharge: number;
  cash: number;
  scan: number;
  creditCard: number;
  expStaffFoodCash: number;
  expDrinksCash: number;
  expGoodiesCash: number;
  expAnimalsCash: number;
  expSupplyCash: number;
  expOtherCash: number;
  expMakroBank: number;
  expOtherBank: number;
  hrSalaryCash: number;
  hrServiceChargeCash: number;
  hrChallengeCash: number;
  vat: number;
  cashToBoss: number;
  closingCashSafe: number;
}
interface ShopStatus {
  locationId: string;
  lastRealDate: string | null;
  lastUpdatedAt: string | null;
  cashSafe: number | null;
  cashSafeDate: string | null;
}
interface AccountingData {
  period: { from: string; to: string };
  locations: { id: string; name: string }[];
  overview: ShopAgg;
  byShop: ShopAgg[];
  dailyTotals: { date: string; revenue: number; expenses: number }[];
  perShopStatus: ShopStatus[];
  monthlyExpenses: { categories: { key: string; label: string }[]; totals: Record<string, number>; entered: boolean };
  completeness: { totalExpected: number; totalFilled: number; percent: number; shopsIncomplete: string[] };
}

function MoneyBar({ value, max, color }: { value: number; max: number; color: string }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--line-2)]">
      <div className="h-full rounded-full" style={{ width: `${pct}%`, background: color }} />
    </div>
  );
}

function LoadingView() {
  return (
    <div className="grid gap-4" aria-label="Chargement des chiffres">
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="h-32 animate-pulse rounded-[var(--r-lg)] border border-[var(--line)] bg-[var(--surface-2)]" />
        <div className="h-32 animate-pulse rounded-[var(--r-lg)] border border-[var(--line)] bg-[var(--surface-2)]" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="h-64 animate-pulse rounded-[var(--r-lg)] border border-[var(--line)] bg-[var(--surface-2)]" />
        <div className="h-64 animate-pulse rounded-[var(--r-lg)] border border-[var(--line)] bg-[var(--surface-2)]" />
      </div>
    </div>
  );
}

// ── Cache local des dernières données connues ────────────────────────────
// L'onglet est démonté à chaque changement (DirectionClient) : sans cache,
// chaque retour sur la Vue d'ensemble affiche un squelette pendant tout le
// fetch. Le snapshot localStorage rend la réouverture instantanée ; le fetch
// tourne quand même en arrière-plan, sous la bannière « mise à jour en cours »
// (même pattern que useReviews côté Reviews). TTL long : c'est une fraîcheur
// indicative, la vraie donnée remplace toujours le snapshot.
const SNAPSHOT_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

function snapshotKey(from: string, to: string, locParam: string): string {
  return `direction:overview:${from}:${to}:${locParam}`;
}

function readSnapshot(key: string): AccountingData | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt: number; data: AccountingData };
    if (!parsed?.data || typeof parsed.savedAt !== "number") return null;
    if (Date.now() - parsed.savedAt > SNAPSHOT_MAX_AGE_MS) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

function writeSnapshot(key: string, data: AccountingData): void {
  try {
    window.localStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), data }));
  } catch {
    // Quota / navigation privée : le snapshot est un bonus, jamais requis.
  }
}

// ── Vue d'ensemble — fusion Dashboard + ancienne Vue d'ensemble ─────────
// Source unique : les accounting sheets (/api/reports/accounting). Jamais la
// journée en cours (sheets remplis à J+1) : la période est bornée à la veille.
export function DirectionOverview() {
  const yesterday = useMemo(() => bangkokYesterday(), []);
  const { from, to, setRange } = useDirectionPeriod();
  const { selectedShops, setSelectedShops } = useDirectionShops();
  const [data, setData] = useState<AccountingData | null>(null);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // locations is derived from server response (already filtered to allowed shops)
  const locations = data?.locations ?? [];

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setError(null);
      const locParam = selectedShops.length > 0 ? selectedShops.join(",") : "all";
      const key = snapshotKey(from, to, locParam);
      // Dernières données connues d'abord : affichage instantané + bannière
      // « mise à jour en cours » pendant que le fetch frais tourne.
      const cached = readSnapshot(key);
      if (cached) {
        setData(cached);
        setUpdating(true);
      } else {
        setUpdating(false);
        setLoading(true);
      }
      try {
        const res = await fetch(`/api/reports/accounting?from=${from}&to=${to}&locations=${locParam}`, { cache: "no-store", signal });
        if (!res.ok) {
          throw new Error(res.status === 403 ? "Vous n’avez pas accès à ces chiffres." : "Impossible de charger les chiffres.");
        }
        const json = (await res.json()) as AccountingData;
        writeSnapshot(key, json);
        setData(json);
      } catch (loadError) {
        if ((loadError as Error).name !== "AbortError") {
          setError(loadError instanceof Error ? loadError.message : "Impossible de charger les chiffres.");
        }
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
          setUpdating(false);
        }
      }
    },
    [from, to, selectedShops],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  // Reconcile selectedShops when allowed locations shrink (admin restricts) — hide disallowed pills
  useEffect(() => {
    if (locations.length === 0) return;
    if (selectedShops.length === 0) return; // empty = all, keep as all
    const filtered = reconcileShopMulti(selectedShops, locations.map((l) => l.id));
    if (filtered.length !== selectedShops.length) {
      setSelectedShops(filtered);
    }
  }, [locations.map((l) => l.id).join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading && !data) {
    return <LoadingView />;
  }
  if (!data && error) {
    return (
      <Card className="gap-3 border-[var(--bad)] bg-[var(--bad-soft)]">
        <CardTitle>Les chiffres ne sont pas disponibles</CardTitle>
        <CardDescription className="text-[var(--bad)]">{error}</CardDescription>
        <Button variant="secondary" className="w-fit" onClick={() => void load()}>Réessayer</Button>
      </Card>
    );
  }
  if (!data) return <div className="dir-empty">Pas de données</div>;

  const o = data.overview;

  // ── Formules existantes — ne pas réinventer
  // revenue = somme ventes net (drinks+ticket+snack+goodies+surcharge) -> o.revenue
  // expenses = expTotal (opérationnel hors RH) -> o.expenses
  // hrCosts = hrTotal -> o.hrCosts
  // Charges fixes mensuelles (recurring costs) -> monthlyExpenses.totals
  const fixedTotal = Object.values(data.monthlyExpenses.totals).reduce((s, v) => s + (v as number), 0);
  const depensesExploitation = o.expenses;
  const chargesRH = o.hrCosts;
  const depensesTotal = depensesExploitation + chargesRH + fixedTotal;

  // ── Fraîcheur des saisies : dernière modification d'une vraie saisie
  const lastUpdate = data.perShopStatus.reduce<string | null>(
    (max, s) => (s.lastUpdatedAt && (!max || s.lastUpdatedAt > max) ? s.lastUpdatedAt : max),
    null,
  );

  // ── Money in — détail des VENTES
  const moneyInRows = [
    { label: "Boissons", value: o.drinks, color: "var(--info)" },
    { label: "Tickets", value: o.tickets, color: "var(--bronze)" },
    { label: "Snacks", value: o.snacks, color: "var(--good)" },
    { label: "Goodies", value: o.goodies, color: "var(--warn)" },
    { label: "Autres", value: o.surcharge, color: "var(--fg-4)" },
  ]
    .filter((r) => r.value !== 0)
    .sort((a, b) => b.value - a.value);
  const moneyInMax = Math.max(...moneyInRows.map((r) => r.value), 1);

  // ── Boutiques — tableau propre, une colonne par métrique
  const shopsAll = data.byShop.map((s) => ({ ...s, _depenses: s.expenses + s.hrCosts }));
  const shops =
    selectedShops.length === 0 || selectedShops.length === locations.length
      ? shopsAll
      : shopsAll.filter((s) => selectedShops.includes(s.locationId));
  const statusByShop = new Map(data.perShopStatus.map((s) => [s.locationId, s]));
  const totals = shops.reduce(
    (acc, s) => ({ ventes: acc.ventes + s.revenue, depenses: acc.depenses + s._depenses }),
    { ventes: 0, depenses: 0 },
  );
  const safeTotal = data.perShopStatus.reduce<number | null>(
    (sum, s) => (s.cashSafe === null ? sum : (sum ?? 0) + s.cashSafe),
    null,
  );

  const fixedCategories = data.monthlyExpenses.categories.map((c) => ({ ...c, amount: data.monthlyExpenses.totals[c.key] ?? 0 }));

  return (
    <div className="dir-stack">
      {/* Snapshot instantané + fetch frais en arrière-plan : la bannière dit
          que ce qui est affiché peut être légèrement en retard. */}
      {updating && (
        <p className="flex items-center gap-2 text-[12px] text-[var(--fg-3)]" role="status">
          <RefreshCwIcon className="size-3.5 animate-spin" aria-hidden />
          Données de la dernière consultation — mise à jour en cours…
        </p>
      )}
      {/* Filtres — même interface que Loyverse : sélecteurs nus, sans labels */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <DateRangePicker value={{ from, to }} onChange={({ from: f, to: t }) => setRange(f, t)} today={yesterday} language="fr" />
          <div className="ml-auto flex items-center gap-2">
            <Button variant="secondary" onClick={() => void load()} disabled={loading}>
              <RefreshCwIcon className={loading ? "animate-spin" : ""} />
              Actualiser
            </Button>
          </div>
        </div>
        {locations.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <ShopMultiSelect
              options={locations}
              selected={selectedShops}
              onChange={setSelectedShops}
              allLabel="Toutes les boutiques"
              getLabel={(loc) => shortShopName(loc.name)}
            />
          </div>
        )}
      </div>

      {/* Fraîcheur + rappel — neutre, sans alarme */}
      <div className="dir-note" style={{ flexDirection: "column", alignItems: "flex-start", gap: 2 }}>
        <span>
          Dernière mise à jour le {lastUpdate ? `${dateLabel(lastUpdate.slice(0, 10), false)} à ${timeLabel(lastUpdate)}` : "—"}
        </span>
        <span>Rappel : les résultats sont une approximation et peuvent varier en fonction des frais réels</span>
      </div>

      {/* 2 gros KPI — leurs détails juste en dessous */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="dir-panel" style={{ gap: 6 }}>
          <h3 className="dir-panel-title">Ventes</h3>
          <span className="dir-equation-value">{fmtMoney(o.revenue)}</span>
        </div>
        <div className="dir-panel" style={{ gap: 6 }}>
          <h3 className="dir-panel-title">Dépenses</h3>
          <span className="dir-equation-value">{fmtMoney(depensesTotal)}</span>
        </div>
      </div>

      {/* Détails des deux KPI, côte à côte */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="dir-panel">
          <h3 className="dir-panel-title">Répartition des ventes</h3>
          <div className="flex flex-col gap-3">
            {moneyInRows.length === 0 ? (
              <p className="py-4 text-center text-sm text-[var(--fg-4)]">Pas de chiffre d’affaires</p>
            ) : (
              moneyInRows.map((r) => (
                <div key={r.label} className="flex items-center gap-3">
                  <span className="w-16 text-xs text-[var(--fg-3)]">{r.label}</span>
                  <MoneyBar value={r.value} max={moneyInMax} color={r.color} />
                  <span className="w-20 text-right font-mono text-xs tabular-nums">{fmtMoney(r.value)}</span>
                </div>
              ))
            )}
            <div className="flex justify-between border-t border-[var(--line)] pt-3 text-xs font-semibold">
              <span>Total ventes</span>
              <span className="font-mono">{fmtMoney(o.revenue)}</span>
            </div>
          </div>
        </div>

        <div className="dir-panel">
          <h3 className="dir-panel-title">Dépenses, par poste</h3>
          <div className="flex flex-col">
            <div className="flex items-center justify-between gap-4 py-2.5">
              <span className="text-[12px] text-[var(--fg-2)]">Exploitation (caisse + banque)</span>
              <span className="font-mono text-[13px] font-semibold tabular-nums">{fmtMoney(depensesExploitation)}</span>
            </div>
            <div className="flex items-center justify-between gap-4 border-t border-[var(--line)] py-2.5">
              <span className="text-[12px] text-[var(--fg-2)]">Salaires &amp; RH</span>
              <span className="font-mono text-[13px] font-semibold tabular-nums">{fmtMoney(chargesRH)}</span>
            </div>
            <div className="flex items-center justify-between gap-4 border-t border-[var(--line)] py-2.5">
              <span className="text-[12px] text-[var(--fg-2)]">Charges fixes mensuelles</span>
              <span className="font-mono text-[13px] font-semibold tabular-nums">{fmtMoney(fixedTotal)}</span>
            </div>
            {fixedCategories.length > 0 && (
              <div className="rounded-[var(--r-sm)] bg-[var(--surface-2)] px-3 py-2">
                {fixedCategories.map((c) => (
                  <div key={c.key} className="flex items-center justify-between gap-4 py-1.5 text-[12px]">
                    <span className="text-[var(--fg-3)]">{c.label}</span>
                    <span className="font-mono tabular-nums">{fmtMoney(c.amount)}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="flex items-center justify-between gap-4 border-t border-[var(--line)] py-2.5 text-[12px] font-semibold">
              <span>Total dépenses</span>
              <span className="font-mono tabular-nums">{fmtMoney(depensesTotal)}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Boutiques — ventes / dépenses / résultat / coffre, une ligne par boutique */}
      <div className="dir-panel">
        <h3 className="dir-panel-title">Boutiques</h3>
        <div className="ui-table-scroll">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[var(--line)] text-left text-xs text-[var(--fg-4)]">
                <th className="py-2 font-medium">Boutique</th>
                <th className="py-2 text-right font-medium">Ventes</th>
                <th className="py-2 text-right font-medium">Dépenses</th>
                <th className="py-2 text-right font-medium" title="Dernier montant connu du coffre">Cash in safe</th>
              </tr>
            </thead>
            <tbody>
              {shops.map((s) => {
                const safe = statusByShop.get(s.locationId);
                const colorKey = shopColorKeyForOption(s.locationName, s.locationId);
                return (
                  <tr key={s.locationId} className="border-b border-[var(--line-2)] last:border-0">
                    <td className="py-2.5 font-medium">
                      <span className="inline-flex items-center gap-2">
                        {colorKey && (
                          <span className="shop-dot" style={shopColorStyle(colorKey) ?? undefined} aria-hidden="true" />
                        )}
                        {shortShopName(s.locationName)}
                      </span>
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums">{fmtMoney(s.revenue)}</td>
                    <td className="py-2.5 text-right font-mono tabular-nums">{fmtMoney(s._depenses)}</td>
                    <td className="py-2.5 text-right font-mono tabular-nums">
                      {safe?.cashSafe === null || safe?.cashSafe === undefined
                        ? <span className="text-[var(--fg-3)]">Non renseigné</span>
                        : fmtMoney(safe.cashSafe)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-[var(--line)] text-[13px] font-semibold">
                <td className="py-2.5">Total</td>
                <td className="py-2.5 text-right font-mono tabular-nums">{fmtMoney(totals.ventes)}</td>
                <td className="py-2.5 text-right font-mono tabular-nums">{fmtMoney(totals.depenses)}</td>
                <td className="py-2.5 text-right font-mono tabular-nums">
                  {safeTotal === null ? <span className="font-normal text-[var(--fg-3)]">—</span> : fmtMoney(safeTotal)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
}
