"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { shopColorKeyForOption, shopColorStyle } from "@/lib/shop-colors";
import { Button, buttonVariants } from "@/components/ui/button";
import { Pill } from "@/components/ui/pill";
import { ShopSingleSelect, SingleDatePicker, DateNavGroup } from "@/components/ui/filters";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { StoreIcon, ClockIcon, ChevronDownIcon, DownloadIcon, ReceiptTextIcon } from "lucide-react";
import { bangkokToday, bangkokYesterday, addDays, capitalizeShop } from "@/lib/loyverse/dates";
import { fmtNum, isZeroDiff, summarizeCashControl, summarizeCashMovements, summarizePayments, summarizeSales, type ShiftLike } from "@/modules/loyverse/lib/shift-summary";
import { detectDayShiftAnomalies } from "@/modules/loyverse/lib/shift-anomalies";
import { reconcilePayments } from "@/modules/loyverse/lib/ticket-reconciliation";
import { buildTicketsCsv, buildReconciliationCsv, buildShiftSummaryCsv, downloadCsv, shiftFilename } from "@/modules/loyverse/lib/shift-export";
import type { TicketRow } from "@/modules/loyverse/lib/ticket-reconciliation";
import { ShiftTicketsSection } from "./ShiftTicketsSection";
import { TicketDetailModal } from "./TicketDetailModal";

function fmtDateTime(v: string | null | undefined): string {
  if (!v) return "—";
  try {
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return String(v);
    return d.toLocaleString("en-GB", { timeZone: "Asia/Bangkok", dateStyle: "short", timeStyle: "short" });
  } catch {
    return String(v);
  }
}

type ShiftRow = {
  id: string;
  account_key: string;
  store_id: string;
  location_id: string | null;
  date: string;
  shifts: Record<string, unknown>[];
  shift_count: number;
  fetched_at: string;
};
type SalesRow = {
  id: string;
  account_key: string;
  store_id: string;
  location_id: string | null;
  date: string;
  sales_by_category: { category_id: string | null; category_name: string; quantity: number; total_money: number }[];
  sales_by_item: { item_id: string | null; item_name: string; category_id: string | null; category_name: string | null; quantity: number; total_money: number }[];
  receipt_count: number;
  fetched_at: string;
};
type SnapshotRow = {
  id: string;
  account_key: string;
  store_id: string;
  location_id: string | null;
  date: string;
  sales_drinks_net: number;
  sales_ticket_net: number;
  sales_snack_net: number;
  sales_goodies_net: number;
  sales_card_surcharge: number;
  vat_7: number;
  payment_cash: number;
  payment_scan: number;
  payment_credit_card: number;
  receipt_count: number;
  fetched_at: string;
};

function AmountCell({ value, strong = false }: { value: number; strong?: boolean }) {
  return (
    <td className={`px-2 py-1.5 text-right font-mono tabular-nums ${strong ? "font-semibold text-[var(--fg)]" : "text-[var(--fg-2)]"}`}>
      {fmtNum(value)}
    </td>
  );
}

function BlockTitle({ children }: { children: React.ReactNode }) {
  return <p className="px-1 text-xs font-semibold text-[var(--fg-3)]">{children}</p>;
}

function ShiftSummary({ shifts, paymentMap }: { shifts: ShiftLike[]; paymentMap: Map<string, string> }) {
  const sales = React.useMemo(() => summarizeSales(shifts), [shifts]);
  const payments = React.useMemo(() => summarizePayments(shifts, paymentMap), [shifts, paymentMap]);
  const cash = React.useMemo(() => summarizeCashControl(shifts), [shifts]);
  const movements = React.useMemo(() => summarizeCashMovements(shifts), [shifts]);

  const salesRows: { label: string; value: number | null; strong?: boolean }[] = [
    { label: "Gross sales", value: sales.gross_sales },
    { label: "Discounts", value: sales.discounts },
    { label: "Refunds", value: sales.refunds },
    { label: "Net sales", value: sales.net_sales, strong: true },
    { label: "Taxes", value: sales.taxes },
    { label: "Surcharge", value: sales.surcharge },
  ].filter((r) => r.value !== null);
  const cashRows: { label: string; value: number | null; prefix?: string; strong?: boolean }[] = [
    { label: "Starting cash", value: cash.starting_cash },
    { label: "Cash payments", value: cash.cash_payments, prefix: "+" },
    { label: "Paid in", value: cash.paid_in, prefix: "+" },
    { label: "Paid out", value: cash.paid_out, prefix: "−" },
    { label: "Cash refunds", value: cash.cash_refunds, prefix: "−" },
    { label: "Expected cash", value: cash.expected_cash, strong: true },
    { label: "Actual cash", value: cash.actual_cash, strong: true },
  ].filter((r) => r.value !== null);

  const paymentTotal = payments.reduce((a, l) => a + l.amount, 0);
  const outTotal = movements.filter((m) => m.kind === "out").reduce((a, m) => a + m.amount, 0);
  const inTotal = movements.filter((m) => m.kind === "in").reduce((a, m) => a + m.amount, 0);
  const diffOk = cash.difference !== null && isZeroDiff(cash.difference);

  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 md:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <BlockTitle>Sales</BlockTitle>
          {salesRows.length === 0 ? (
            <p className="rounded bg-[var(--bg-2)] px-3 py-3 text-center text-xs text-[var(--fg-4)]">No sales totals in this shift.</p>
          ) : (
            <div className="overflow-hidden rounded border border-[var(--line)]">
              <table className="w-full text-xs">
                <thead className="bg-[var(--bg-2)] text-[11px] uppercase tracking-wide text-[var(--fg-4)]">
                  <tr><th className="px-2 py-1.5 text-left font-medium">Item</th><th className="px-2 py-1.5 text-right font-medium">THB</th></tr>
                </thead>
                <tbody>
                  {salesRows.map((r) => (
                    <tr key={r.label} className={`border-t border-[var(--line)] first:border-t-0 ${r.strong ? "bg-[var(--bg-2)]" : ""}`}>
                      <td className={`px-2 py-1.5 ${r.strong ? "font-semibold" : "font-medium"}`}>{r.label}</td>
                      <AmountCell value={r.value as number} strong={r.strong} />
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <div className="flex flex-col gap-1.5">
          <BlockTitle>Payments</BlockTitle>
          {payments.length === 0 ? (
            <p className="rounded bg-[var(--bg-2)] px-3 py-3 text-center text-xs text-[var(--fg-4)]">No payments in this shift.</p>
          ) : (
            <div className="overflow-hidden rounded border border-[var(--line)]">
              <table className="w-full text-xs">
                <thead className="bg-[var(--bg-2)] text-[11px] uppercase tracking-wide text-[var(--fg-4)]">
                  <tr><th className="px-2 py-1.5 text-left font-medium">Payment method</th><th className="px-2 py-1.5 text-right font-medium">THB</th></tr>
                </thead>
                <tbody>
                  {payments.map((p) => (
                    <tr key={p.id} className="border-t border-[var(--line)] first:border-t-0">
                      <td className="px-2 py-1.5 font-medium">{p.label}</td>
                      <AmountCell value={p.amount} />
                    </tr>
                  ))}
                  <tr className="border-t border-[var(--line)] bg-[var(--bg-2)]">
                    <td className="px-2 py-1.5 font-semibold">Total collected</td>
                    <AmountCell value={paymentTotal} strong />
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <BlockTitle>Cash control</BlockTitle>
        {cashRows.length === 0 && cash.difference === null ? (
          <p className="rounded bg-[var(--bg-2)] px-3 py-3 text-center text-xs text-[var(--fg-4)]">No cash control data in this shift.</p>
        ) : (
          <div className="overflow-hidden rounded border border-[var(--line)]">
            <table className="w-full text-xs">
              <thead className="bg-[var(--bg-2)] text-[11px] uppercase tracking-wide text-[var(--fg-4)]">
                <tr><th className="px-2 py-1.5 text-left font-medium">Item</th><th className="px-2 py-1.5 text-right font-medium">THB</th></tr>
              </thead>
              <tbody>
                {cashRows.map((r) => (
                  <tr key={r.label} className={`border-t border-[var(--line)] first:border-t-0 ${r.strong ? "bg-[var(--bg-2)]" : ""}`}>
                    <td className={`px-2 py-1.5 ${r.strong ? "font-semibold" : ""}`}>
                      {r.prefix ? <span className="mr-1 text-[var(--fg-4)]">{r.prefix}</span> : null}{r.label}
                    </td>
                    <AmountCell value={r.value as number} strong={r.strong} />
                  </tr>
                ))}
                {cash.difference !== null && (
                  <tr className="border-t border-[var(--line)]">
                    <td className="px-2 py-1.5">
                      <span className="inline-flex items-center gap-2 font-semibold">
                        Cash difference
                        <Pill tone={diffOk ? "good" : "bad"} size="sm" dot>{diffOk ? "OK" : "Mismatch"}</Pill>
                      </span>
                    </td>
                    <td className={`px-2 py-1.5 text-right font-mono tabular-nums font-semibold ${diffOk ? "text-[var(--good)]" : "text-[var(--bad)]"}`}>
                      {fmtNum(cash.difference)}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <BlockTitle>Cash movements</BlockTitle>
        {movements.length === 0 ? (
          <p className="rounded bg-[var(--bg-2)] px-3 py-3 text-center text-xs text-[var(--fg-4)]">No cash movements.</p>
        ) : (
          <div className="overflow-hidden rounded border border-[var(--line)]">
            <table className="w-full text-xs">
              <thead className="bg-[var(--bg-2)] text-[11px] uppercase tracking-wide text-[var(--fg-4)]">
                <tr><th className="px-2 py-1.5 text-left font-medium">Movement</th><th className="px-2 py-1.5 text-left font-medium">Comment</th><th className="px-2 py-1.5 text-right font-medium">THB</th></tr>
              </thead>
              <tbody>
                {movements.map((m, i) => (
                  <tr key={`${m.label}-${m.reason}-${i}`} className="border-t border-[var(--line)] first:border-t-0">
                    <td className="px-2 py-1.5 font-medium whitespace-nowrap">{m.label}</td>
                    <td className="px-2 py-1.5 text-[var(--fg-2)]">{m.reason}</td>
                    <AmountCell value={m.amount} />
                  </tr>
                ))}
                {inTotal > 0 && (
                  <tr className="border-t border-[var(--line)] bg-[var(--bg-2)]">
                    <td className="px-2 py-1.5 font-semibold" colSpan={2}>Total in</td>
                    <AmountCell value={inTotal} strong />
                  </tr>
                )}
                {outTotal > 0 && (
                  <tr className="border-t border-[var(--line)] bg-[var(--bg-2)]">
                    <td className="px-2 py-1.5 font-semibold" colSpan={2}>Total out</td>
                    <AmountCell value={outTotal} strong />
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

/** One figure of the KPI band: quiet label above, tabular mono value. */
function KpiBandItem({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-[11px] text-[var(--fg-4)]">{label}</span>
      <span className="font-mono text-sm font-medium tabular-nums text-[var(--fg)]">{children}</span>
    </div>
  );
}

function CollapsibleSection({ title, icon, defaultOpen = true, children }: { title: string; icon: React.ReactNode; defaultOpen?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = React.useState(defaultOpen);
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-1.5 rounded px-1 py-1 text-left text-xs font-semibold text-[var(--fg-3)] hover:bg-[var(--bg-2)]"
      >
        {icon}
        <span className="flex-1">{title}</span>
        <ChevronDownIcon className={`size-3.5 shrink-0 transition-transform ${open ? "" : "-rotate-90"}`} />
      </button>
      {open && children}
    </div>
  );
}

export function ShiftsPreview({ initialDate }: { initialDate?: string }) {
  const [date, setDate] = React.useState<string>(() => initialDate ?? bangkokYesterday());
  const [selectedStore, setSelectedStore] = React.useState<string | null>(null);
  // Un shop = une location Nexus ; tous les store_id Loyverse du groupe
  // (l'ancien POS garde son historique sous son propre store_id).
  const [shops, setShops] = React.useState<{ key: string; name: string; account_key: string; storeIds: string[] }[]>([]);
  const [shiftRows, setShiftRows] = React.useState<ShiftRow[]>([]);
  const [salesRows, setSalesRows] = React.useState<SalesRow[]>([]);
  const [snapshotRows, setSnapshotRows] = React.useState<SnapshotRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [syncing, setSyncing] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [paymentMap, setPaymentMap] = React.useState<Map<string, string>>(new Map());
  // Tickets du jour (loyverse_receipts) — filtre type de paiement pour la
  // table et l'export.
  const [tickets, setTickets] = React.useState<TicketRow[]>([]);
  const [ticketsLoading, setTicketsLoading] = React.useState(false);
  const [ticketsError, setTicketsError] = React.useState<string | null>(null);
  const [paymentFilter, setPaymentFilter] = React.useState<string | null>(null);
  const [ticketsRefresh, setTicketsRefresh] = React.useState(0);
  // Ticket ouvert en détail (modale papier).
  const [detailTicket, setDetailTicket] = React.useState<TicketRow | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    async function loadShops() {
      try {
        const [dashRes, statusRes] = await Promise.all([
          fetch(`/api/loyverse/dashboard?days=30&date=${bangkokToday()}`, { cache: "no-store" }).then((r) => r.json()),
          fetch("/api/loyverse/status", { cache: "no-store" }).then((r) => r.json()).catch(() => null),
        ]);
        const perStore = (dashRes?.per_store as { store_id: string; account_key: string; location_id: string | null }[] | undefined) ?? [];
        const map = new Map<string, { key: string; name: string; account_key: string; storeIds: string[] }>();
        for (const s of perStore) {
          const key = s.location_id ?? s.store_id;
          const existing = map.get(key);
          if (existing) {
            if (!existing.storeIds.includes(s.store_id)) existing.storeIds.push(s.store_id);
          } else {
            map.set(key, { key, name: capitalizeShop(s.account_key), account_key: s.account_key, storeIds: [s.store_id] });
          }
        }
        if (map.size === 0 && statusRes?.accounts) {
          for (const a of statusRes.accounts as { key: string; label: string }[]) {
            if (!map.has(a.key)) map.set(a.key, { key: a.key, name: capitalizeShop(a.key), account_key: a.key, storeIds: [a.key] });
          }
        }
        const list = Array.from(map.values()).sort((a, b) => a.account_key.localeCompare(b.account_key));
        if (!cancelled) {
          setShops(list);
          if (list.length > 0 && !selectedStore) setSelectedStore(list[0].key);
        }
      } catch {}
    }
    loadShops();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    fetch("/api/loyverse/payment-types", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (cancelled) return;
        const m = new Map<string, string>();
        for (const pt of (j.payment_types as { id: string; name?: string; type?: string }[]) ?? []) {
          const label = pt.name ?? pt.type ?? pt.id;
          // Normalize to bucket-like label: keep original name but lowercase for display
          m.set(pt.id, label);
        }
        setPaymentMap(m);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const fetchAll = React.useCallback(async (d: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/loyverse/day?date=${d}`, { cache: "no-store" }).then((x) => x.json());
      if (res.error) throw new Error(res.error);
      setShiftRows((res.shifts as ShiftRow[]) ?? []);
      setSalesRows((res.sales as SalesRow[]) ?? []);
      setSnapshotRows((res.snapshots as SnapshotRow[]) ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => { fetchAll(date); }, [date, fetchAll]);

  const todayStr = bangkokToday();
  // Tous les store_ids de la location sélectionnée (+ ceux vus dans les
  // lignes chargées partageant la location — couvre un swap hors fenêtre 30j).
  const storeFilter = React.useMemo(() => {
    const shop = shops.find((s) => s.key === selectedStore);
    if (!shop) return null;
    const set = new Set(shop.storeIds);
    for (const r of [...shiftRows, ...salesRows, ...snapshotRows]) {
      if (!set.has(r.store_id) && r.location_id && r.location_id === shop.key) set.add(r.store_id);
    }
    return set;
  }, [shops, selectedStore, shiftRows, salesRows, snapshotRows]);
  const shiftForStore = React.useMemo(() => (storeFilter ? shiftRows.filter((r) => storeFilter.has(r.store_id)) : []), [shiftRows, storeFilter]);
  const salesForStore = React.useMemo(() => (storeFilter ? salesRows.filter((r) => storeFilter.has(r.store_id)) : []), [salesRows, storeFilter]);
  const hasShift = shiftForStore.length > 0;
  const hasSales = salesForStore.length > 0;
  const isArchived = hasShift && hasSales;
  const selectedShop = shops.find((s) => s.key === selectedStore) ?? null;
  const totalShifts = shiftForStore.reduce((s, r) => s + (r.shift_count ?? r.shifts.length), 0);

  // Tickets du jour — lecture locale (loyverse_receipts, rempli par la sync),
  // rechargés à chaque changement de jour/shop ou après une sync.
  const storeIdsKey = React.useMemo(
    () => (storeFilter ? Array.from(storeFilter).sort().join(",") : ""),
    [storeFilter],
  );
  React.useEffect(() => {
    if (!storeIdsKey) {
      setTickets([]);
      return;
    }
    let cancelled = false;
    setTicketsLoading(true);
    setTicketsError(null);
    fetch(`/api/loyverse/day-tickets?date=${date}&stores=${encodeURIComponent(storeIdsKey)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (cancelled) return;
        if (j.error) throw new Error(j.error);
        setTickets((j.receipts as TicketRow[]) ?? []);
      })
      .catch((e) => !cancelled && setTicketsError(e instanceof Error ? e.message : String(e)))
      .finally(() => !cancelled && setTicketsLoading(false));
    return () => { cancelled = true; };
  }, [date, storeIdsKey, ticketsRefresh]);

  // ── Derived values for the KPI band, exports and reconciliation ──
  const allShifts = React.useMemo(() => shiftForStore.flatMap((r) => r.shifts as ShiftLike[]), [shiftForStore]);
  const salesSummary = React.useMemo(() => summarizeSales(allShifts), [allShifts]);
  const shiftPayments = React.useMemo(() => summarizePayments(allShifts, paymentMap), [allShifts, paymentMap]);
  const cashControl = React.useMemo(() => summarizeCashControl(allShifts), [allShifts]);
  const cashMovements = React.useMemo(() => summarizeCashMovements(allShifts), [allShifts]);
  const reconciliation = React.useMemo(() => reconcilePayments(tickets, shiftPayments, paymentMap), [tickets, shiftPayments, paymentMap]);
  const anomaly = React.useMemo(() => detectDayShiftAnomalies(allShifts, date), [allShifts, date]);
  const receiptCount = salesForStore.reduce((a, r) => a + (r.receipt_count ?? 0), 0);
  const paymentTotal = shiftPayments.reduce((a, l) => a + l.amount, 0);
  const shopLabel = selectedShop?.name ?? selectedStore ?? "";

  const handleSync = async () => {
    setSyncing(true);
    setError(null);
    try {
      const res = await fetch("/api/loyverse/sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dates: [date] }) });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? "Sync failed");
      await fetchAll(date);
      setTicketsRefresh((n) => n + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSyncing(false);
    }
  };

  // ── CSV exports (client-side, current day + shop + filters) ──
  const exportTickets = () => {
    if (tickets.length === 0) return;
    downloadCsv(shiftFilename(date, shopLabel, "tickets"), buildTicketsCsv(tickets, { date, shop: shopLabel, paymentFilterId: paymentFilter, paymentMap }));
  };
  const exportSummary = () => {
    downloadCsv(shiftFilename(date, shopLabel, "shift-summary"), buildShiftSummaryCsv({ date, shop: shopLabel, sales: salesSummary, payments: shiftPayments, cash: cashControl, movements: cashMovements }));
  };
  const exportReconciliation = () => {
    if (reconciliation.length === 0) return;
    downloadCsv(shiftFilename(date, shopLabel, "reconciliation"), buildReconciliationCsv(reconciliation));
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Toolbar — plain row, no card: same layout as the Sales module
          (date nav + actions, shop pills, status hard right). */}
      <div className="flex flex-wrap items-center gap-2">
        <DateNavGroup
          onPrev={() => setDate((d) => addDays(d, -1))}
          onNext={() => setDate((d) => addDays(d, 1))}
          nextDisabled={date >= todayStr}
        >
          <SingleDatePicker value={date} onChange={setDate} />
        </DateNavGroup>
        <Button size="sm" onClick={handleSync} disabled={syncing || loading}>
          {syncing ? "Synchronisation…" : isArchived ? "Synchroniser" : "Synchroniser Loyverse"}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger
            className={buttonVariants({ variant: "secondary", size: "sm" })}
            disabled={!hasShift && !hasSales}
            aria-label="Exporter en CSV"
          >
            <DownloadIcon className="size-3.5" />
            Export
            <ChevronDownIcon className="size-3" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuItem onClick={exportTickets} disabled={tickets.length === 0}>
              Tickets du jour{paymentFilter ? " (filtre actif)" : ""} — CSV
            </DropdownMenuItem>
            <DropdownMenuItem onClick={exportSummary} disabled={!hasShift}>
              Résumé du shift — CSV
            </DropdownMenuItem>
            <DropdownMenuItem onClick={exportReconciliation} disabled={reconciliation.length === 0}>
              Rapprochement paiements — CSV
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        {shops.length === 0 ? (
          <span className="text-xs text-[var(--fg-4)]">Chargement shops…</span>
        ) : (
          <ShopSingleSelect
            options={shops.map((shop) => ({ id: shop.key, name: shop.name }))}
            value={selectedStore ?? ""}
            onChange={setSelectedStore}
          />
        )}
        <span className="ml-auto flex items-center gap-2 text-xs">
          {isArchived ? <Pill tone="good" size="sm" dot>Archived</Pill> : date === todayStr ? <Pill tone="neutral" size="sm" dot>Open</Pill> : <Pill tone="warn" size="sm" dot>To sync</Pill>}
          <span className="text-[var(--fg-4)]">{date}</span>
        </span>
      </div>

      {error && <div className="rounded-[var(--r-sm)] border border-[var(--bad-soft)] bg-[var(--bad-soft)] px-3 py-2 text-sm text-[var(--bad)]">{error}</div>}

      {!selectedStore ? (
        <Card><CardContent className="py-10 text-center text-sm text-[var(--fg-4)]">Select a shop above.</CardContent></Card>
      ) : loading ? (
        <Card className="animate-pulse"><CardContent className="py-6"><div className="h-4 w-32 rounded bg-[var(--line-2)]" /><div className="mt-3 h-20 rounded bg-[var(--line)]" /></CardContent></Card>
      ) : !hasShift && !hasSales ? (
        <Card shopName={selectedShop?.name ?? selectedStore}>
          <CardContent className="py-10 text-center">
            <p className="text-sm font-medium text-[var(--fg-3)]">No archived data for {selectedShop ? selectedShop.name : selectedStore} on {date}</p>
            <p className="mt-1 text-xs text-[var(--fg-4)]">The day is saved on the first sync (shift + sales) and stays accessible even at D+60.</p>
            <Button size="sm" className="mt-3" onClick={handleSync} disabled={syncing}>{syncing ? "…" : `Synchroniser ${date}`}</Button>
          </CardContent>
        </Card>
      ) : (
        <>
        <Card shopName={selectedShop?.name ?? selectedStore}>
          <CardHeader className="pb-3">
            <CardTitle className="flex flex-wrap items-center gap-2 text-sm">
              <span className="shop-dot" style={shopColorStyle(shopColorKeyForOption(selectedShop?.name ?? selectedStore)) ?? undefined} aria-hidden="true" />
              <StoreIcon className="size-4 text-[var(--bronze)]" />
              <span className="capitalize">{selectedShop ? selectedShop.name : shiftForStore[0]?.account_key ?? salesForStore[0]?.account_key ?? "—"}</span>
              <span className="font-mono text-xs font-normal text-[var(--fg-4)]">· {date}</span>
              <Pill tone={totalShifts ? "good" : "neutral"} size="sm" dot>{totalShifts} {totalShifts === 1 ? "shift" : "shifts"}</Pill>
              <span className="ml-auto text-xs font-normal text-[var(--fg-4)]">fetch {fmtDateTime(shiftForStore[0]?.fetched_at ?? salesForStore[0]?.fetched_at ?? null)}</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {/* KPI band — the four numbers this page exists to answer,
                before any table: net, tickets, payments, cash gap. */}
            <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 rounded-[var(--r-md)] bg-[var(--bg-2)] px-3 py-2.5 md:grid-cols-4">
              <KpiBandItem label="Net du jour">
                {salesSummary.net_sales === null ? "—" : fmtNum(salesSummary.net_sales)}
              </KpiBandItem>
              <KpiBandItem label="Tickets">{Math.round(receiptCount).toLocaleString("en-US")}</KpiBandItem>
              <KpiBandItem label="Paiements">{fmtNum(paymentTotal)}</KpiBandItem>
              <div className="flex flex-col gap-0.5">
                <span className="text-[11px] text-[var(--fg-4)]">Écart caisse</span>
                {cashControl.difference === null ? (
                  <span className="font-mono text-sm font-medium tabular-nums text-[var(--fg-4)]">—</span>
                ) : (
                  <span className="flex items-center gap-1.5">
                    <span
                      className={`font-mono text-sm font-medium tabular-nums ${isZeroDiff(cashControl.difference) ? "text-[var(--good)]" : "text-[var(--bad)]"}`}
                    >
                      {fmtNum(cashControl.difference)}
                    </span>
                    <Pill tone={isZeroDiff(cashControl.difference) ? "good" : "bad"} size="sm" dot>
                      {isZeroDiff(cashControl.difference) ? "OK" : "Mismatch"}
                    </Pill>
                  </span>
                )}
              </div>
            </div>

            {anomaly.warning && (
              <div className="rounded border border-[var(--warn)] bg-[var(--warn-soft)] px-3 py-2 text-xs text-[var(--warn)]">
                ⚠️ {anomaly.warning}
              </div>
            )}

            <CollapsibleSection title="Résumé du shift" icon={<ClockIcon className="size-3.5" />} defaultOpen={false}>
              {allShifts.length === 0 ? (
                <p className="rounded bg-[var(--bg-2)] px-3 py-3 text-center text-xs text-[var(--fg-4)]">Pas de shift Loyverse pour ce jour.</p>
              ) : (
                <>
                  <ShiftSummary shifts={allShifts} paymentMap={paymentMap} />
                  {totalShifts > 1 && (
                    <p className="px-1 text-[11px] text-[var(--fg-4)]">{totalShifts} shifts aggregated for this day.</p>
                  )}
                </>
              )}
            </CollapsibleSection>

            <CollapsibleSection title="Tickets" icon={<ReceiptTextIcon className="size-3.5" />} defaultOpen={false}>
              <ShiftTicketsSection
                date={date}
                tickets={tickets}
                loading={ticketsLoading}
                error={ticketsError}
                paymentMap={paymentMap}
                shiftPayments={shiftPayments}
                paymentFilter={paymentFilter}
                onPaymentFilterChange={setPaymentFilter}
                onSync={handleSync}
                syncing={syncing}
                onOpenTicket={setDetailTicket}
              />
            </CollapsibleSection>
          </CardContent>
        </Card>

        <TicketDetailModal
          ticket={detailTicket}
          shopLabel={shopLabel || (selectedShop?.name ?? detailTicket?.account_key ?? "")}
          paymentMap={paymentMap}
          onClose={() => setDetailTicket(null)}
        />
      </>
      )}
    </div>
  );
}
