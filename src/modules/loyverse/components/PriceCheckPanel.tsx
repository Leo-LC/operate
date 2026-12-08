"use client";

import * as React from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Pill, type PillTone } from "@/components/ui/pill";
import { PillButton } from "@/components/ui/pill-button";
import { DateInput } from "@/components/ui/date-input";
import { Drawer } from "@/components/ui/drawer";
import { cn } from "@/lib/utils";
import { bangkokToday } from "@/lib/dates";
import { shopColorKeyForOption, shopColorStyle } from "@/lib/shop-colors";
import {
  AlertTriangleIcon,
  ChevronDownIcon,
  CircleCheckIcon,
  Loader2Icon,
  RefreshCwIcon,
  TicketIcon,
} from "lucide-react";
import type { AuditedLine, TicketOption } from "@/modules/loyverse/lib/receipts-audit";
import type { PriceAuditResponse, ShopPriceSummary } from "@/modules/loyverse/lib/price-audit";

// ── Onglet "Price Check" (owner-only) ─────────────────────────────────────────
// Une case par shop : chaque ticket contrôlé doit avoir autant de boissons que
// de prix DISCOUNT et autant de "sans boisson" que de prix FULL PRICE. Clic sur
// la case → drawer avec tous les tickets (source : reçus stockés au sync).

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

function fmtTimeFr(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" });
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
function CheckPair({ label, actual, expected }: { label: string; actual: number; expected: number }) {
  const ok = actual === expected;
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
function CheckCell({ label, actual, expected, empty }: { label: string; actual: number; expected: number; empty: boolean }) {
  if (empty) {
    return (
      <div className="px-4 py-3">
        <p className="text-[10px] font-medium uppercase tracking-wide text-[var(--fg-4)]">{label}</p>
        <p className="font-mono text-[22px] font-bold leading-tight text-[var(--fg-4)]">—</p>
      </div>
    );
  }
  const ok = actual === expected;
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
  const totalChecked = shops.reduce((s, sh) => s + sh.checked, 0);
  const totalFlagged = shops.reduce((s, sh) => s + sh.flagged, 0);
  const lastStoredAt = shops.reduce<string | null>(
    (acc, sh) => (acc === null || (sh.stored_at ?? "") > acc ? sh.stored_at : acc),
    null,
  );
  const drawerShop = shops.find((s) => s.account_key === drawerKey) ?? null;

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
            <span className="text-[11px] font-normal text-[var(--fg-4)]">
              Boissons ↔ DISCOUNT · Sans boisson ↔ FULL PRICE — un ticket, une option
            </span>
          </CardTitle>
          <CardDescription>
            Chaque ticket doit avoir autant de boissons que de prix « DISCOUNT(buy drink) » et autant de tickets sans
            boisson que de prix « FULL PRICE(no drink) ».
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-2">
          <DateInput
            value={date}
            onChange={(e) => setDate((e.target as HTMLInputElement).value || bangkokToday())}
            className="w-[130px]"
            aria-label="Date contrôlée"
          />
          {!loading && !error && (
            <span className="text-xs text-[var(--fg-4)]" role="status">
              {totalReceipts > 0 ? (
                <>
                  ✓ {totalReceipts} reçu{totalReceipts > 1 ? "s" : ""} stocké{totalReceipts > 1 ? "s" : ""}
                  {totalChecked > 0 && ` · ${totalChecked} contrôlé${totalChecked > 1 ? "s" : ""}`}
                  {totalFlagged > 0 && (
                    <span className="text-[var(--bad)]">
                      {" "}
                      · {totalFlagged} non conforme{totalFlagged > 1 ? "s" : ""}
                    </span>
                  )}
                  {lastStoredAt && ` · maj ${fmtTimeFr(lastStoredAt)}`}
                </>
              ) : (
                "Aucun ticket stocké pour cette date"
              )}
            </span>
          )}
          <div className="ml-auto flex items-center gap-2">
            {syncError && <span className="max-w-[280px] truncate text-xs text-[var(--bad)]">{syncError}</span>}
            {canSync && (
              <Button onClick={handleSync} disabled={syncing || loading} size="default">
                <RefreshCwIcon className={cn("size-3.5", syncing && "animate-spin")} />
                {syncing ? "Syncing…" : "Sync Loyverse"}
              </Button>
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
            const status = shopStatus(shop);
            const noDrink = Math.max(shop.entries - shop.drinks, 0);
            const optionTotal = shop.full + shop.discount;
            const discountRate = optionTotal > 0 ? Math.round((shop.discount / optionTotal) * 100) : null;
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
                  <Pill tone={status.tone} size="sm" dot>
                    {status.label}
                  </Pill>
                </div>

                <div className="grid grid-cols-2 divide-x divide-[var(--line)] border-b border-[var(--line)]">
                  <CheckCell label="Boissons ↔ Discount" actual={shop.drinks} expected={shop.discount} empty={shop.checked === 0} />
                  <CheckCell label="Sans boisson ↔ Full" actual={noDrink} expected={shop.full} empty={shop.checked === 0} />
                </div>

                <CardContent className="space-y-1.5 px-4 pb-3 pt-2.5">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-[11px]">
                    <span className="text-[var(--fg-4)]">
                      <span className="mono font-semibold text-[var(--fg-2)]">{shop.receipt_count}</span> tickets
                    </span>
                    <span className="text-[var(--fg-4)]">
                      <span className="mono font-semibold text-[var(--fg-2)]">{shop.checked}</span> contrôlés
                    </span>
                    {discountRate !== null && (
                      <span className="text-[var(--fg-4)]">
                        DISCOUNT <span className="mono font-semibold text-[var(--accent)]">{discountRate}%</span>
                      </span>
                    )}
                  </div>
                  {shop.unknown > 0 && (
                    <p className="flex items-center gap-1 text-[11px] text-[var(--warn)]">
                      <AlertTriangleIcon className="size-3 shrink-0" />
                      {shop.unknown} ligne{shop.unknown > 1 ? "s" : ""} ticket sans option reconnue
                    </p>
                  )}
                  <p className="text-[10px] text-[var(--fg-4)]">Dernière maj {fmtTimeFr(shop.stored_at)} · cliquer pour les tickets</p>
                </CardContent>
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
              <PillButton active={onlyFlagged} onClick={() => setOnlyFlagged((v) => !v)}>
                Non conformes uniquement
              </PillButton>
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
                          <CheckPair label="Boissons" actual={r.drinks} expected={r.discount} />
                          <CheckPair label="Sans boisson" actual={rNoDrink} expected={r.full} />
                          {r.unknown_option > 0 && (
                            <span className="text-[var(--warn)]">{r.unknown_option} option(s) inconnue(s)</span>
                          )}
                        </div>
                      )}
                      {r.lines.map((l: AuditedLine, i) => (
                        <div key={`${expKey}-${i}`} className="flex items-center gap-2 text-[11px]">
                          <span className="min-w-0 flex-1 truncate text-[var(--fg-2)]">{l.item_name}</span>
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
                          <span
                            className="shrink-0 text-[10px] font-medium uppercase tracking-wide"
                            style={{ color: bucketColor(l.bucket) }}
                          >
                            {bucketLabel(l.bucket)}
                            {l.exempt ? " · exempté" : ""}
                          </span>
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
