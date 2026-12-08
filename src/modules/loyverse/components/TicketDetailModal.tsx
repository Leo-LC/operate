"use client";

import * as React from "react";
import { Modal } from "@/components/ui/modal";
import { Pill } from "@/components/ui/pill";
import { AlertTriangleIcon } from "lucide-react";
import { fmtNum } from "@/modules/loyverse/lib/shift-summary";
import type { TicketRow } from "@/modules/loyverse/lib/ticket-reconciliation";

/**
 * Ticket detail as a receipt paper: items, variants, payments, total.
 * Reads only the stored data (loyverse_receipts + loyverse_receipt_items)
 * — nothing re-fetches Loyverse.
 */

type Line = {
  line_index: number;
  item_id: string | null;
  item_name: string;
  variant_name: string | null;
  quantity: number;
  unit_price: number;
  total_money: number;
};

type Detail = {
  account_key: string;
  store_id: string;
  date: string;
  receipt_number: string;
  time: string;
  type: "SALE" | "REFUND" | "CANCELLED";
  total: number;
  payments: { payment_type_id?: string; name?: string; type?: string; money_amount?: number }[];
  employee_id: string | null;
  fetched_at: string;
  lines: Line[];
};

/** The click origin — identifies the stored ticket to open. */
export type TicketRef = Pick<TicketRow, "account_key" | "store_id" | "date" | "receipt_number">;

function Dashed() {
  return <div className="my-2.5 border-t border-dashed border-[var(--line)]" aria-hidden />;
}

export function TicketDetailModal({
  ticket,
  shopLabel,
  paymentMap,
  onClose,
}: {
  ticket: TicketRef | null;
  /** Shop display name — the paper header. */
  shopLabel: string;
  paymentMap: Map<string, string>;
  onClose: () => void;
}) {
  const [detail, setDetail] = React.useState<Detail | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const key = ticket ? `${ticket.account_key}|${ticket.store_id}|${ticket.date}|${ticket.receipt_number}` : "";

  React.useEffect(() => {
    setDetail(null);
    setError(null);
    if (!ticket) return;
    let cancelled = false;
    fetch(
      `/api/loyverse/ticket-detail?account_key=${encodeURIComponent(ticket.account_key)}&store_id=${encodeURIComponent(ticket.store_id)}&date=${ticket.date}&receipt_number=${encodeURIComponent(ticket.receipt_number)}`,
      { cache: "no-store" },
    )
      .then((r) => r.json())
      .then((j) => {
        if (cancelled) return;
        if (j.error) throw new Error(j.error);
        setDetail(j.receipt as Detail);
      })
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : String(e)));
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const labelOf = (id: string) => paymentMap.get(id) ?? id;

  return (
    <Modal
      open={ticket !== null}
      onClose={onClose}
      width={380}
      compact
      title={ticket ? `Ticket ${ticket.receipt_number}` : "Ticket"}
      description={ticket ? `${shopLabel} · ${ticket.date}` : undefined}
    >
      {ticket === null ? null : error ? (
        <div className="flex items-center gap-2 rounded bg-[var(--bad-soft)] px-3 py-2 text-xs text-[var(--bad)]">
          <AlertTriangleIcon className="size-3.5 shrink-0" />
          {error}
        </div>
      ) : detail === null ? (
        <div aria-busy="true" className="flex flex-col gap-2">
          <div className="mx-auto h-4 w-32 animate-pulse rounded bg-[var(--line-2)]" />
          <div className="h-px border-t border-dashed border-[var(--line)]" />
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center justify-between">
              <div className="h-3.5 animate-pulse rounded bg-[var(--line-2)]" style={{ width: `${44 - i * 8}%` }} />
              <div className="h-3.5 w-14 animate-pulse rounded bg-[var(--line-2)]" />
            </div>
          ))}
          <div className="h-3.5 w-20 animate-pulse rounded bg-[var(--line-2)]" />
          <div className="mt-2 flex justify-between">
            <div className="h-5 w-12 animate-pulse rounded bg-[var(--line-2)]" />
            <div className="h-5 w-20 animate-pulse rounded bg-[var(--line-2)]" />
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-1.5 text-xs">
          {/* Paper header — shop, date/time, cashier */}
          <div className="text-center">
            <p className="text-[13px] font-semibold tracking-wide">{shopLabel.toUpperCase()}</p>
            <p className="text-[11px] text-[var(--fg-4)]">
              {detail.date} · {detail.time}
              {/* employee_id is a Loyverse UUID until we have an employee map —
                  hide it rather than showing raw noise. */}
              {detail.employee_id && !/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(detail.employee_id) && (
                <span> · {detail.employee_id}</span>
              )}
            </p>
          </div>

          {detail.type !== "SALE" && (
            <div className="mx-auto">
              <Pill size="sm" tone={detail.type === "REFUND" ? "warn" : "bad"}>
                {detail.type === "REFUND" ? "Remboursement" : "Ticket annulé"}
              </Pill>
            </div>
          )}

          <Dashed />

          {/* Items */}
          {detail.lines.length === 0 ? (
            <p className="py-1 text-center text-[11px] text-[var(--fg-4)]">
              Aucune ligne d’article stockée pour ce ticket.
            </p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {detail.lines.map((l) => (
                <li key={l.line_index} className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0">
                    <span className="font-mono tabular-nums text-[var(--fg-3)]">
                      {l.quantity % 1 === 0 ? l.quantity : l.quantity.toFixed(2)} ×{" "}
                    </span>
                    <span className="text-[var(--fg-2)]">{l.item_name}</span>
                    {l.variant_name && (
                      <span className="block text-[10px] text-[var(--fg-4)]">{l.variant_name}</span>
                    )}
                  </span>
                  <span className="shrink-0 font-mono tabular-nums">{fmtNum(l.total_money)}</span>
                </li>
              ))}
            </ul>
          )}

          {/* Payments */}
          {detail.payments.length > 0 && (
            <>
              <Dashed />
              <ul className="flex flex-col gap-1">
                {detail.payments.map((p, i) => (
                  <li key={`${p.payment_type_id ?? p.name ?? i}`} className="flex items-baseline justify-between gap-3">
                    <span className="text-[var(--fg-2)]">{labelOf(p.payment_type_id ?? p.name ?? "?")}</span>
                    <span className="font-mono tabular-nums">{fmtNum(p.money_amount ?? 0)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}

          <Dashed />

          {/* Total — the figure the paper exists for */}
          <div className="flex items-baseline justify-between gap-3">
            <span className="font-semibold">{detail.type === "REFUND" ? "Remboursé" : "Total"}</span>
            <span className="font-mono text-base font-semibold tabular-nums">
              {detail.type === "REFUND" ? "−" : ""}{fmtNum(detail.total)}
            </span>
          </div>

          <p className="mt-1 text-center text-[10px] text-[var(--fg-4)]">
            Synchronisé le {new Date(detail.fetched_at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}
          </p>
        </div>
      )}
    </Modal>
  );
}
