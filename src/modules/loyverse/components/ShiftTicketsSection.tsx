"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Pill } from "@/components/ui/pill";
import { PillButton } from "@/components/ui/pill-button";
import { fmtNum, type PaymentLine } from "@/modules/loyverse/lib/shift-summary";
import { reconcilePayments } from "@/modules/loyverse/lib/ticket-reconciliation";
import type { TicketRow } from "@/modules/loyverse/lib/ticket-reconciliation";

/** Sortable columns of the tickets table. */
export type TicketSortKey = "time" | "receipt" | "type" | "payment" | "total";

/** Stable sort by column; `payment` sorts on the first payment label. */
export function sortTickets(tickets: TicketRow[], key: TicketSortKey, dir: 1 | -1, paymentMap: Map<string, string>): TicketRow[] {
  const val = (t: TicketRow): string | number => {
    switch (key) {
      case "time": return t.time;
      case "receipt": return t.receipt_number;
      case "type": return t.type;
      case "payment": return t.payments[0] ? (paymentMap.get(t.payments[0].payment_type_id ?? "") ?? t.payments[0].name ?? t.payments[0].payment_type_id ?? "") : "";
      case "total": return t.type === "REFUND" ? -t.total : t.total;
    }
  };
  return [...tickets].sort((a, b) => {
    const va = val(a);
    const vb = val(b);
    const cmp = typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb));
    return cmp * dir || a.receipt_number.localeCompare(b.receipt_number);
  });
}

/** Clickable column header: cycles asc → desc on click, arrow shows the active direction. */
function SortHeader({
  label,
  sortKey,
  sort,
  onToggle,
  align = "left",
}: {
  label: string;
  sortKey: TicketSortKey;
  sort: { key: TicketSortKey; dir: 1 | -1 };
  onToggle: (key: TicketSortKey) => void;
  align?: "left" | "right";
}) {
  const active = sort.key === sortKey;
  return (
    <th
      className={`px-2 py-1.5 font-medium ${align === "right" ? "text-right" : "text-left"}`}
      aria-sort={active ? (sort.dir === 1 ? "ascending" : "descending") : "none"}
    >
      <button
        type="button"
        onClick={() => onToggle(sortKey)}
        className={`inline-flex items-center gap-0.5 uppercase tracking-wide transition-colors hover:text-[var(--fg-2)] ${active ? "text-[var(--fg-2)]" : ""}`}
      >
        {label}
        <span aria-hidden className={`text-[9px] leading-none ${active ? "opacity-100" : "opacity-25"}`}>
          {active && sort.dir === -1 ? "▼" : "▲"}
        </span>
      </button>
    </th>
  );
}

/**
 * Tickets of the day + the tickets-vs-shift payments reconciliation.
 *
 * The reconciliation is the reason this section exists: one line per payment
 * type, tickets total vs shift report total, the gap highlighted — the
 * "quelques balles manquantes sur la carte bleue" hunt at a glance.
 */
export function ShiftTicketsSection({
  date,
  tickets,
  loading,
  error,
  paymentMap,
  shiftPayments,
  paymentFilter,
  onPaymentFilterChange,
  onSync,
  syncing,
  onOpenTicket,
}: {
  date: string;
  tickets: TicketRow[];
  loading: boolean;
  error: string | null;
  paymentMap: Map<string, string>;
  shiftPayments: PaymentLine[];
  paymentFilter: string | null;
  onPaymentFilterChange: (id: string | null) => void;
  onSync: () => void;
  syncing: boolean;
  /** Row click → ticket detail modal. */
  onOpenTicket?: (ticket: TicketRow) => void;
}) {
  // Payment types present in the day's tickets, biggest total first.
  const paymentTypes = React.useMemo(() => {
    const m = new Map<string, number>();
    for (const t of tickets) {
      if (t.type === "CANCELLED") continue;
      const mult = t.type === "REFUND" ? -1 : 1;
      for (const p of t.payments) {
        const id = p.payment_type_id ?? p.name ?? "?";
        m.set(id, (m.get(id) ?? 0) + (p.money_amount ?? 0) * mult);
      }
    }
    return Array.from(m.entries()).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  }, [tickets]);

  const labelOf = React.useCallback(
    (id: string) => paymentMap.get(id) ?? id,
    [paymentMap],
  );

  const visible = React.useMemo(() => {
    if (!paymentFilter) return tickets;
    return tickets.filter((t) =>
      t.payments.some((p) => (p.payment_type_id ?? p.name ?? "?") === paymentFilter),
    );
  }, [tickets, paymentFilter]);

  // Tri sur les en-têtes (heure | ticket | type | paiement | total).
  const [sort, setSort] = React.useState<{ key: TicketSortKey; dir: 1 | -1 }>({ key: "time", dir: 1 });
  const sorted = React.useMemo(
    () => sortTickets(visible, sort.key, sort.dir, paymentMap),
    [visible, sort, paymentMap],
  );
  const toggleSort = (key: TicketSortKey) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: 1 }));

  const visibleTotal = React.useMemo(() => {
    if (!paymentFilter) return visible.reduce((a, t) => a + (t.type === "REFUND" ? -t.total : t.total), 0);
    return visible.reduce((a, t) => {
      const mult = t.type === "REFUND" ? -1 : 1;
      const amt = t.payments
        .filter((p) => (p.payment_type_id ?? p.name ?? "?") === paymentFilter)
        .reduce((s, p) => s + (p.money_amount ?? 0), 0);
      return a + amt * mult;
    }, 0);
  }, [visible, paymentFilter]);

  const reconciliation = React.useMemo(
    () => reconcilePayments(tickets, shiftPayments, paymentMap),
    [tickets, shiftPayments, paymentMap],
  );
  const hasGap = reconciliation.some((r) => Math.abs(r.diff) >= 0.005);

  if (loading && tickets.length === 0) {
    return (
      <div aria-busy="true" className="flex flex-col gap-2">
        <div className="h-5 w-40 animate-pulse rounded bg-[var(--line-2)]" />
        <div className="h-24 animate-pulse rounded bg-[var(--line-2)]" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded border border-[var(--bad-soft)] bg-[var(--bad-soft)] px-3 py-2 text-xs text-[var(--bad)]">
        {error}
      </div>
    );
  }

  if (tickets.length === 0) {
    return (
      <div className="rounded border border-dashed border-[var(--line)] bg-[var(--bg-2)] px-3 py-5 text-center">
        <p className="text-xs text-[var(--fg-4)]">
          Aucun ticket enregistré pour le {date} — le jour n’a probablement pas été synchronisé.
        </p>
        <Button size="sm" variant="secondary" className="mt-2" onClick={onSync} disabled={syncing}>
          {syncing ? "Synchronisation…" : `Synchroniser ${date}`}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {/* Payment-type filter — chips carry their signed total so the filter
          itself already answers "how much went through this type?". */}
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrer par type de paiement">
        <PillButton active={paymentFilter === null} onClick={() => onPaymentFilterChange(null)}>
          Tous
        </PillButton>
        {paymentTypes.map(([id, total]) => (
          <PillButton key={id} active={paymentFilter === id} onClick={() => onPaymentFilterChange(paymentFilter === id ? null : id)}>
            {labelOf(id)} <span className="ml-1 font-mono tabular-nums text-[11px] opacity-70">{fmtNum(total)}</span>
          </PillButton>
        ))}
      </div>

      <div className="overflow-auto rounded border border-[var(--line)]">
        <table className="w-full text-xs">
          <thead className="bg-[var(--bg-2)] text-[11px] text-[var(--fg-4)]">
            <tr>
              <SortHeader label="Heure" sortKey="time" sort={sort} onToggle={toggleSort} />
              <SortHeader label="Ticket" sortKey="receipt" sort={sort} onToggle={toggleSort} />
              <SortHeader label="Type" sortKey="type" sort={sort} onToggle={toggleSort} />
              <SortHeader label="Paiement" sortKey="payment" sort={sort} onToggle={toggleSort} />
              <SortHeader label="Total" sortKey="total" sort={sort} onToggle={toggleSort} align="right" />
            </tr>
          </thead>
          <tbody>
            {sorted.map((t) => (
              <tr
                key={`${t.receipt_number}-${t.time}`}
                className={`border-t border-[var(--line)] first:border-t-0 ${onOpenTicket ? "cursor-pointer transition-colors hover:bg-[var(--row-hover)]" : ""}`}
                onClick={onOpenTicket ? () => onOpenTicket(t) : undefined}
              >
                <td className="px-2 py-1.5 font-mono tabular-nums text-[var(--fg-3)]">{t.time}</td>
                <td className="px-2 py-1.5 font-mono">
                  {onOpenTicket ? (
                    <button
                      type="button"
                      className="rounded-[var(--r-sm)] underline decoration-[var(--line-strong)] decoration-dotted underline-offset-2 outline-none transition-colors hover:decoration-[var(--accent)] hover:text-[var(--accent)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                      onClick={(e) => { e.stopPropagation(); onOpenTicket(t); }}
                      aria-label={`Ouvrir le ticket ${t.receipt_number}`}
                    >
                      {t.receipt_number}
                    </button>
                  ) : (
                    t.receipt_number
                  )}
                </td>
                <td className="px-2 py-1.5">
                  <Pill
                    size="sm"
                    tone={t.type === "REFUND" ? "warn" : t.type === "CANCELLED" ? "bad" : "neutral"}
                  >
                    {t.type}
                  </Pill>
                </td>
                <td className="px-2 py-1.5 text-[var(--fg-2)]">
                  {t.payments.length === 0
                    ? <span className="text-[var(--fg-4)]">—</span>
                    : t.payments.map((p, i) => (
                        <span key={`${p.payment_type_id ?? p.name ?? i}`}>
                          {i > 0 && <span className="text-[var(--fg-4)]"> · </span>}
                          {labelOf(p.payment_type_id ?? p.name ?? "?")}
                          {typeof p.money_amount === "number" && (
                            <span className="font-mono tabular-nums text-[11px] text-[var(--fg-4)]"> {fmtNum(p.money_amount)}</span>
                          )}
                        </span>
                      ))}
                </td>
                <td className="px-2 py-1.5 text-right font-mono tabular-nums">
                  {t.type === "REFUND" ? "−" : ""}{fmtNum(t.total)}
                </td>
              </tr>
            ))}
            <tr className="border-t border-[var(--line)] bg-[var(--bg-2)]">
              <td colSpan={4} className="px-2 py-1.5 font-semibold">
                Total {paymentFilter ? `— ${labelOf(paymentFilter)}` : `(${visible.length} tickets)`}
              </td>
              <td className="px-2 py-1.5 text-right font-mono tabular-nums font-semibold">{fmtNum(visibleTotal)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      {onOpenTicket && (
        <p className="px-1 text-[11px] text-[var(--fg-4)]">
          Clique sur un ticket pour l’ouvrir en détail.
        </p>
      )}

      {/* Reconciliation — all payment types, gap first. */}
      <div className="flex flex-col gap-1.5">
        <p className="px-1 text-xs font-semibold text-[var(--fg-3)]">
          Rapprochement paiements — tickets vs shift
          {hasGap && (
            <span className="ml-2 font-normal text-[var(--bad)]">écart détecté</span>
          )}
        </p>
        <div className="overflow-auto rounded border border-[var(--line)]">
          <table className="w-full text-xs">
            <thead className="bg-[var(--bg-2)] text-[11px] uppercase tracking-wide text-[var(--fg-4)]">
              <tr>
                <th className="px-2 py-1.5 text-left font-medium">Paiement</th>
                <th className="px-2 py-1.5 text-right font-medium">Tickets</th>
                <th className="px-2 py-1.5 text-right font-medium">Shift</th>
                <th className="px-2 py-1.5 text-right font-medium">Écart</th>
              </tr>
            </thead>
            <tbody>
              {reconciliation.map((r) => {
                const ok = Math.abs(r.diff) < 0.005;
                return (
                  <tr key={r.id} className="border-t border-[var(--line)] first:border-t-0">
                    <td className="px-2 py-1.5 font-medium">{r.label}</td>
                    <td className="px-2 py-1.5 text-right font-mono tabular-nums">{fmtNum(r.ticketsTotal)}</td>
                    <td className="px-2 py-1.5 text-right font-mono tabular-nums">{fmtNum(r.shiftTotal)}</td>
                    <td
                      className={`px-2 py-1.5 text-right font-mono tabular-nums font-semibold ${ok ? "text-[var(--fg-4)]" : "bg-[var(--bad-soft)] text-[var(--bad)]"}`}
                    >
                      {fmtNum(r.diff)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="px-1 text-[11px] text-[var(--fg-4)]">
          Écart = tickets − shift. Les tickets annulés sont exclus, les remboursements sont négatifs.
        </p>
      </div>
    </div>
  );
}
