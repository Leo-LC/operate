"use client";

import * as React from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Pill, type PillTone } from "@/components/ui/pill";
import { PillButton } from "@/components/ui/pill-button";
import { DateInput } from "@/components/ui/date-input";
import { DateNavGroup } from "@/components/ui/filters";
import { Drawer } from "@/components/ui/drawer";
import { cn } from "@/lib/utils";
import { bangkokToday, addDays } from "@/lib/loyverse/dates";
import { shopColorKeyForOption, shopColorStyle } from "@/lib/shop-colors";
import {
  AlertTriangleIcon,
  ChevronDownIcon,
  CircleCheckIcon,
  Loader2Icon,
  RefreshCwIcon,
  TicketIcon,
} from "lucide-react";
import type { AuditedLine, AuditedReceipt, TicketOption } from "@/modules/loyverse/lib/receipts-audit";
import type { PriceAuditResponse, ShopPriceSummary } from "@/modules/loyverse/lib/price-audit";

// ── Onglet "Price Check" (owner-only) ─────────────────────────────────────────
// Une case par shop : chaque prix DISCOUNT doit avoir au moins une boisson
// (plus de boissons = bonus, pas une erreur) et aucun ticket FULL PRICE ne
// doit être accompagné d'une boisson. Clic sur la case → drawer avec tous les
// tickets (source : reçus stockés au sync).
// Un clic « Vu » marque l'heure du contrôle (localStorage) : les cases ne
// montrent ensuite que les tickets nouveaux depuis ce moment — l'audit continue
// de flagger tous les tickets, le marquage ne change que l'affichage.

interface Props {
  canSync?: boolean;
}

function fmtTHBShort(n: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "THB", maximumFractionDigits: 0 }).format(n);
}

function fmtDayFr(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return date;
  return d.toLocaleDateString("fr-FR", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" });
}

function bucketLabel(bucket: string): string {
  switch (bucket) {
    case "drinks":
      return "Boisson";
    case "ticket":
      return "Entrée";
    case "snack":
      return "Animal Food";
    case "goodies":
      return "Merch";
    case "surcharge":
      return "Frais";
    default:
      return "Non classé";
  }
}

function bucketColor(bucket: string): string {
  switch (bucket) {
    case "drinks":
      return "var(--info)";
    case "ticket":
      return "var(--bronze, var(--accent))";
    case "snack":
      return "var(--warn)";
    case "goodies":
      return "var(--fg-3)";
    case "surcharge":
      return "var(--fg-4)";
    default:
      return "var(--fg-4)";
  }
}

function optionBadge(option: TicketOption | undefined): string {
  switch (option) {
    case "discount":
      return "bg-[var(--accent-soft)] text-[var(--accent)]";
    case "full":
      return "bg-[var(--surface-2)] text-[var(--fg-3)] border border-[var(--line)]";
    default:
      return "bg-[var(--warn-soft)] text-[var(--warn)]";
  }
}

function optionBadgeLabel(option: TicketOption | undefined): string {
  switch (option) {
    case "discount":
      return "Discount";
    case "full":
      return "Full";
    default:
      return "Option ?";
  }
}

/** "Boissons 12 ↔ DISCOUNT 12 ✓" — un des deux contrôles du ticket. */
function CheckPair({ label, actual, expected, ok }: { label: string; actual: number; expected: number; ok: boolean }) {
  return (
    <span className="flex items-center gap-1">
      <span className="text-[var(--fg-4)]">{label}</span>
      <span className={cn("mono font-semibold tabular-nums", ok ? "text-[var(--fg-2)]" : "text-[var(--bad)]")}>
        {actual} ↔ {expected}
      </span>
      {ok ? (
        <CircleCheckIcon className="size-3 text-[var(--good)]" />
      ) : (
        <AlertTriangleIcon className="size-3 text-[var(--bad)]" />
      )}
    </span>
  );
}

/** Cellule géante du contrôle : "12 / 12 ✓". */
function CheckCell({ label, actual, expected, ok, empty }: { label: string; actual: number; expected: number; ok: boolean; empty: boolean }) {
  if (empty) {
    return (
      <div className="px-4 py-3">
        <p className="text-[10px] font-medium uppercase tracking-wide text-[var(--fg-4)]">{label}</p>
        <p className="font-mono text-[22px] font-bold leading-tight text-[var(--fg-4)]">—</p>
      </div>
    );
  }
  return (
    <div className="px-4 py-3">
      <p className="text-[10px] font-medium uppercase tracking-wide text-[var(--fg-4)]">{label}</p>
      <p className="flex items-baseline gap-1.5">
        <span className={cn("font-mono text-[22px] font-bold leading-tight tabular-nums", ok ? "text-[var(--fg)]" : "text-[var(--bad)]")}>
          {actual}
        </span>
        <span className="text-[13px] text-[var(--fg-4)]">/</span>
        <span className={cn("font-mono text-[22px] font-bold leading-tight tabular-nums", ok ? "text-[var(--fg)]" : "text-[var(--bad)]")}>
          {expected}
        </span>
        {ok ? (
          <CircleCheckIcon className="size-4 shrink-0 text-[var(--good)]" />
        ) : (
          <AlertTriangleIcon className="size-4 shrink-0 text-[var(--bad)]" />
        )}
      </p>
    </div>
  );
}

function shopStatus(shop: ShopPriceSummary): { tone: PillTone; label: string } {
  if (shop.checked === 0) return { tone: "neutral", label: shop.receipt_count > 0 ? "Aucun ticket" : "Aucun reçu" };
  if (shop.flagged > 0) return { tone: "bad", label: `${shop.flagged} non conforme${shop.flagged > 1 ? "s" : ""}` };
  return { tone: "good", label: "Conforme" };
}

// ── Marquage « vu » (localStorage, owner-only) ────────────────────────────────
// Un clic « Vu » sur un shop enregistre la version des données vues (l'heure
// de la dernière sync de CE shop, pas l'heure du clic) ; seuls les tickets
// encaissés APRÈS cette sync sont ensuite considérés comme nouveaux. Ainsi
// « vu · données de 13:33 » reste vrai même si le clic a eu lieu à 15:07 — et
// incite à resynchroniser si la version est vieille. L'audit continue de
// flagger tous les tickets : le marquage ne change que l'affichage des cases.
// Par device (localStorage) — le plus simple, pas de table ni RLS.

const SEEN_KEY = "loyverse.priceCheck.seen";

type SeenMap = Record<string, string>; // "account_key|date" -> ISO du clic

function loadSeen(): SeenMap {
  try {
    return JSON.parse(window.localStorage.getItem(SEEN_KEY) ?? "{}") as SeenMap;
  } catch {
    return {};
  }
}

function fmtClock(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" });
}

function fmtSyncStamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `le ${d.toLocaleDateString("fr-FR", { day: "numeric", month: "short", timeZone: "Asia/Bangkok" })} à ${fmtClock(iso)}`;
}

interface NewStats {
  checked: number;
  flagged: number;
  entries: number;
  drinks: number;
  full: number;
  discount: number;
}

/** Statistiques limitées aux tickets nouveaux depuis le marquage « vu ». */
function newStatsFor(shop: ShopPriceSummary, seenISO: string | null): NewStats {
  if (!seenISO) {
    return { checked: shop.checked, flagged: shop.flagged, entries: shop.entries, drinks: shop.drinks, full: shop.full, discount: shop.discount };
  }
  const seenMs = Date.parse(seenISO);
  const stats: NewStats = { checked: 0, flagged: 0, entries: 0, drinks: 0, full: 0, discount: 0 };
  for (const r of shop.receipts) {
    if (r.type !== "SALE" || r.entries === 0) continue;
    if (!r.receipt_date || Date.parse(r.receipt_date) <= seenMs) continue;
    stats.checked++;
    if (!r.option_ok) stats.flagged++;
    stats.entries += r.entries;
    stats.drinks += r.drinks;
    stats.full += r.full;
    stats.discount += r.discount;
  }
  return stats;
}

/** Reçu arrivé après le dernier « vu » (tout est nouveau tant que rien n'est marqué). */
function isNewReceipt(r: AuditedReceipt, seenISO: string | null): boolean {
  if (!seenISO) return true;
  const seenMs = Date.parse(seenISO);
  return !!(r.receipt_date && Date.parse(r.receipt_date) > seenMs);
}

export function PriceCheckPanel({ canSync = true }: Props) {
  const [date, setDate] = React.useState(() => bangkokToday());
  const [data, setData] = React.useState<PriceAuditResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [syncing, setSyncing] = React.useState(false);
  const [syncError, setSyncError] = React.useState<string | null>(null);
  const [drawerKey, setDrawerKey] = React.useState<string | null>(null);
  const [onlyFlagged, setOnlyFlagged] = React.useState(false);
  const [expanded, setExpanded] = React.useState<Set<string>>(new Set());
  const [seen, setSeen] = React.useState<SeenMap>({});

  const loadData = React.useCallback(async (d: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/loyverse/price-audit?date=${encodeURIComponent(d)}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((json as { error?: string }).error ?? "Fetch failed");
      setData(json as PriceAuditResponse);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadData(date);
  }, [date, loadData]);

  React.useEffect(() => {
    setSeen(loadSeen());
  }, []);

  const markSeen = React.useCallback((shopKey: string, d: string, dataISO: string) => {
    setSeen((prev) => {
      const next = { ...prev, [`${shopKey}|${d}`]: dataISO };
      try {
        window.localStorage.setItem(SEEN_KEY, JSON.stringify(next));
      } catch {
        // quota / mode privé — l'état en mémoire suffit pour la session
      }
      return next;
    });
  }, []);

  const handleSync = async () => {
    setSyncing(true);
    setSyncError(null);
    try {
      const res = await fetch("/api/loyverse/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dates: [date] }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((json as { error?: string }).error ?? "Sync failed");
      await loadData(date);
    } catch (e) {
      setSyncError(e instanceof Error ? e.message : String(e));
    } finally {
      setSyncing(false);
    }
  };

  const shops = data?.shops ?? [];
  const totalReceipts = shops.reduce((s, sh) => s + sh.receipt_count, 0);
  const lastStoredAt = shops.reduce<string | null>(
    (acc, sh) => (acc === null || (sh.stored_at ?? "") > acc ? sh.stored_at : acc),
    null,
  );
  const drawerShop = shops.find((s) => s.account_key === drawerKey) ?? null;
  const drawerSeen = drawerShop ? seen[`${drawerShop.account_key}|${date}`] ?? null : null;

  const openReceipts = (shop: ShopPriceSummary) =>
    onlyFlagged ? shop.receipts.filter((r) => r.type === "SALE" && r.entries > 0 && !r.option_ok) : shop.receipts;

  const toggleExpanded = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  return (
    <div className="flex flex-col gap-4">
      {/* Contrôle : date + statut + sync (bouton identique aux autres tabs) */}
      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <TicketIcon className="size-4 text-[var(--accent)]" />
              Contrôle prix
            </span>
          </CardTitle>
          <CardDescription>
            Chaque prix « DISCOUNT(buy drink) » doit avoir au moins une boisson (plus de boissons = bonus), et aucun
            ticket « FULL PRICE(no drink) » ne doit être accompagn&eacute; d&apos;une boisson.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-2">
          <DateNavGroup
            onPrev={() => setDate((d) => addDays(d, -1))}
            onNext={() => setDate((d) => addDays(d, 1))}
            nextDisabled={date >= bangkokToday()}
          >
            <DateInput
              value={date}
              onChange={(e) => setDate((e.target as HTMLInputElement).value || bangkokToday())}
              className="w-[130px]"
              aria-label="Date contrôlée"
            />
          </DateNavGroup>
          {canSync && (
            <Button onClick={handleSync} disabled={syncing || loading} size="default" className="ml-1">
              <RefreshCwIcon className={cn("size-3.5", syncing && "animate-spin")} />
              {syncing ? "Syncing…" : "Sync Loyverse"}
            </Button>
          )}
          <div className="ml-auto flex items-center gap-2">
            {syncError && <span className="max-w-[280px] truncate text-xs text-[var(--bad)]">{syncError}</span>}
            {lastStoredAt && (
              <span className="text-[11px] text-[var(--fg-4)]" title={lastStoredAt}>
                Dernière sync {fmtSyncStamp(lastStoredAt)}
              </span>
            )}
          </div>
        </CardContent>
      </Card>

      {loading ? (
        <div className="flex justify-center py-16">
          <Loader2Icon className="size-6 animate-spin text-[var(--fg-4)]" />
        </div>
      ) : error ? (
        <Card className="py-10 text-center">
          <p className="text-sm text-[var(--bad)]">{error}</p>
          <Button className="mx-auto mt-3" variant="outline" onClick={() => void loadData(date)}>
            Réessayer
          </Button>
        </Card>
      ) : totalReceipts === 0 ? (
        <Card className="items-center gap-2 py-12 text-center">
          <TicketIcon className="size-7 text-[var(--fg-4)]" />
          <p className="text-sm font-medium text-[var(--fg)]">Aucun ticket stocké pour le {fmtDayFr(date)}</p>
          <p className="max-w-md text-xs text-[var(--fg-4)]">
            Les reçus sont stockés à chaque sync. Lance une sync pour importer les tickets de cette journée.
          </p>
          {canSync && (
            <Button className="mt-2" onClick={handleSync} disabled={syncing}>
              <RefreshCwIcon className={cn("size-3.5", syncing && "animate-spin")} />
              {syncing ? "Syncing…" : "Sync Loyverse"}
            </Button>
          )}
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
          {shops.map((shop) => {
            const seenISO = seen[`${shop.account_key}|${date}`] ?? null;
            const stats = newStatsFor(shop, seenISO);
            const noDrink = Math.max(stats.entries - stats.drinks, 0);
            const status: { tone: PillTone; label: string } = !seenISO
              ? shopStatus(shop)
              : stats.checked === 0
                ? { tone: "neutral", label: "À jour" }
                : stats.flagged > 0
                  ? { tone: "bad", label: `${stats.flagged} nouveau${stats.flagged > 1 ? "s" : ""} non conforme${stats.flagged > 1 ? "s" : ""}` }
                  : { tone: "good", label: "Conforme" };
            return (
              <Card
                key={shop.account_key}
                flush
                shopName={shop.account_key}
                onClick={() => {
                  setDrawerKey(shop.account_key);
                  setOnlyFlagged(false);
                  setExpanded(new Set());
                }}
                className="cursor-pointer overflow-hidden p-0 transition-all duration-200 hover:shadow-md hover:-translate-y-0.5 active:scale-[0.99]"
              >
                <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-3">
                  <p
                    className="flex min-w-0 items-center gap-2 truncate text-[13px] font-semibold leading-none text-[var(--fg)]"
                    style={{ textTransform: "capitalize" }}
                  >
                    <span
                      className="shop-dot"
                      style={shopColorStyle(shopColorKeyForOption(shop.account_key)) ?? undefined}
                      aria-hidden="true"
                    />
                    {shop.label}
                  </p>
                  <span className="flex shrink-0 items-center gap-1.5">
                    <Pill tone={status.tone} size="sm" dot>
                      {status.label}
                    </Pill>
                    <PillButton
                      onClick={(e) => {
                        e.stopPropagation();
                        // « Vu » = version des données vues (dernière sync du shop),
                        // pas l'heure du clic — sinon le stamp est trompeur.
                        markSeen(shop.account_key, date, shop.stored_at ?? new Date().toISOString());
                      }}
                      title="Marquer ces tickets comme pris en compte — seuls les nouveaux seront remontés"
                    >
                      <CircleCheckIcon className="size-3" />
                      Vu
                    </PillButton>
                  </span>
                </div>

                <div className="grid grid-cols-2 divide-x divide-[var(--line)] border-b border-[var(--line)]">
                  <CheckCell label="1 Drink = Discount price" actual={stats.drinks} expected={stats.discount} ok={stats.drinks >= stats.discount} empty={stats.checked === 0} />
                  <CheckCell label="No drink = Full price" actual={noDrink} expected={stats.full} ok={noDrink === stats.full} empty={stats.checked === 0} />
                </div>

                {seenISO && (
                  <CardContent className="px-4 pb-2.5 pt-2">
                    <p className="text-[10px] text-[var(--fg-4)]">
                      Vu · données de {fmtClock(seenISO)} · {stats.checked > 0 ? `${stats.checked} nouveau${stats.checked > 1 ? "s" : ""}` : "rien de nouveau"}
                    </p>
                    <p className="text-[10px] text-[var(--fg-4)]">
                      Total jour : {shop.checked} contrôlé{shop.checked > 1 ? "s" : ""}
                      {shop.flagged > 0 ? ` · ${shop.flagged} non conforme${shop.flagged > 1 ? "s" : ""}` : ""}
                    </p>
                  </CardContent>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* Drawer tickets d'un shop */}
      <Drawer
        open={drawerShop !== null}
        onClose={() => setDrawerKey(null)}
        title={drawerShop ? drawerShop.label : undefined}
        description={drawerShop ? `Tickets du ${fmtDayFr(date)}` : undefined}
        width={520}
        footer={
          drawerShop ? (
            <div className="flex items-center justify-between gap-3">
              <span className="text-[11px] tabular-nums text-[var(--fg-4)]">
                {drawerShop.receipt_count} ticket{drawerShop.receipt_count > 1 ? "s" : ""}
                {drawerShop.checked > 0 && ` · ${drawerShop.checked} contrôlé${drawerShop.checked > 1 ? "s" : ""}`}
                {drawerShop.flagged > 0 && (
                  <span className="text-[var(--bad)]">
                    {" "}
                    · {drawerShop.flagged} non conforme{drawerShop.flagged > 1 ? "s" : ""}
                  </span>
                )}
              </span>
              <span className="flex items-center gap-2">
                <PillButton active={onlyFlagged} onClick={() => setOnlyFlagged((v) => !v)}>
                  Non conformes uniquement
                </PillButton>
                <PillButton
                  onClick={() =>
                    drawerShop &&
                    markSeen(
                      drawerShop.account_key,
                      date,
                      drawerShop.stored_at ?? new Date().toISOString(),
                    )
                  }
                  title="Marquer ces tickets comme pris en compte — seuls les nouveaux seront remontés"
                >
                  <CircleCheckIcon className="size-3" />
                  Vu
                </PillButton>
              </span>
            </div>
          ) : undefined
        }
      >
        {!drawerShop ? null : openReceipts(drawerShop).length === 0 ? (
          <p className="py-6 text-center text-sm text-[var(--fg-4)]">
            {onlyFlagged ? "Aucun ticket non conforme." : "Aucun ticket ce jour-là."}
          </p>
        ) : (
          <div className="flex flex-col gap-1.5">
            {openReceipts(drawerShop).map((r, idx) => {
              const expKey = `${r.receipt_number}-${idx}`;
              const open = expanded.has(expKey);
              const flagged = r.type === "SALE" && r.entries > 0 && !r.option_ok;
              const rNoDrink = Math.max(r.entries - r.drinks, 0);
              return (
                <div
                  key={expKey}
                  className={cn(
                    "overflow-hidden rounded-[var(--r-sm)] border",
                    flagged ? "border-[var(--bad-soft)] bg-[var(--bad-soft)]" : "border-[var(--line)]"
                  )}
                >
                  <button
                    type="button"
                    onClick={() => toggleExpanded(expKey)}
                    className="flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-[var(--row-hover)]"
                  >
                    <ChevronDownIcon
                      className={cn("size-3.5 shrink-0 text-[var(--fg-4)] transition-transform", open && "rotate-180")}
                    />
                    <span className="mono w-[44px] shrink-0 text-[12px] tabular-nums text-[var(--fg-2)]">{r.time}</span>
                    {flagged && <AlertTriangleIcon className="size-3.5 shrink-0 text-[var(--bad)]" />}
                    {drawerSeen && isNewReceipt(r, drawerSeen) && (
                      <span className="shrink-0 rounded-full bg-[var(--accent-soft)] px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-[var(--accent)]">
                        Nouveau
                      </span>
                    )}
                    <span className="mono min-w-0 flex-1 truncate text-[11px] text-[var(--fg-4)]">{r.receipt_number}</span>
                    {r.type !== "SALE" && (
                      <span className="shrink-0 rounded-full bg-[var(--line-2)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--fg-3)]">
                        {r.type === "REFUND" ? "Remb." : "Annulé"}
                      </span>
                    )}
                    <span className="mono shrink-0 text-[12px] tabular-nums text-[var(--fg-2)]">
                      E {r.entries} · D {r.drinks}
                    </span>
                    <span className="mono w-[64px] shrink-0 text-right text-[11px] tabular-nums text-[var(--fg-4)]">
                      {fmtTHBShort(r.total)}
                    </span>
                  </button>
                  {open && (
                    <div className="flex flex-col gap-1 border-t border-[var(--line)] bg-[var(--surface)] px-3 py-2">
                      {r.type === "SALE" && r.entries > 0 && (
                        <div className="mb-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[var(--r-sm)] bg-[var(--surface-2)] px-2 py-1.5 text-[10px]">
                          <CheckPair label="Boissons" actual={r.drinks} expected={r.discount} ok={r.drinks >= r.discount} />
                          <CheckPair label="Sans boisson" actual={rNoDrink} expected={r.full} ok={rNoDrink === r.full} />
                          {r.unknown_option > 0 && (
                            <span className="text-[var(--warn)]">{r.unknown_option} option(s) inconnue(s)</span>
                          )}
                        </div>
                      )}
                      {r.lines.map((l: AuditedLine, i) => (
                        <div key={`${expKey}-${i}`} className="flex items-center gap-2 text-[11px]">
                          <span className="min-w-0 flex-1 truncate text-[var(--fg-2)]">{l.item_name}</span>
                          {l.bucket === "ticket" && l.option_label && (
                            <span
                              className="mono max-w-[120px] shrink-0 truncate text-[9px] text-[var(--fg-4)]"
                              title={l.option_label}
                            >
                              {l.option_label}
                            </span>
                          )}
                          {l.bucket === "ticket" && (
                            <span
                              className={cn(
                                "shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide",
                                optionBadge(l.option)
                              )}
                              title={l.option_label}
                            >
                              {optionBadgeLabel(l.option)}
                            </span>
                          )}
                          {/* Ligne ticket : le badge Discount/Full parle de lui-même. */}
                          {l.bucket !== "ticket" && (
                            <span
                              className="shrink-0 text-[10px] font-medium uppercase tracking-wide"
                              style={{ color: bucketColor(l.bucket) }}
                            >
                              {bucketLabel(l.bucket)}
                              {l.exempt ? " · exempté" : ""}
                            </span>
                          )}
                          <span className="mono w-[36px] shrink-0 text-right tabular-nums text-[var(--fg-3)]">
                            ×{l.quantity}
                          </span>
                          <span className="mono w-[64px] shrink-0 text-right tabular-nums text-[var(--fg-2)]">
                            {fmtTHBShort(l.total)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Drawer>
    </div>
  );
}
