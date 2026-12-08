/**
 * Slim ticket rows built from raw Loyverse receipts — the pure half of the
 * `loyverse_receipts` persistence (the sync does the I/O).
 *
 * No line_items: the table exists to answer "tickets par type de paiement vs
 * paiements du shift" (the credit-card gap hunt), not to re-serve item detail
 * (the Analysis tab owns that).
 */

import type { LoyverseReceipt } from "@/modules/loyverse-sandbox/types";

export type TicketType = "SALE" | "REFUND" | "CANCELLED";

export interface TicketRow {
  account_key: string;
  store_id: string;
  location_id: string | null;
  date: string;
  receipt_number: string;
  /** HH:mm in Bangkok time. */
  time: string;
  type: TicketType;
  /** Absolute receipt total (THB). */
  total: number;
  payments: { payment_type_id?: string; name?: string; type?: string; money_amount?: number }[];
}

function bangkokTime(iso: string | undefined): string {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" });
}

export function ticketTypeOf(receipt: LoyverseReceipt): TicketType {
  if (receipt.cancelled_at) return "CANCELLED";
  return receipt.receipt_type === "REFUND" ? "REFUND" : "SALE";
}

/**
 * Map one day's receipts (single store) to upsertable ticket rows.
 * Refunds keep their positive absolute total — the `type` column carries the
 * sign semantics, so a refund never silently cancels a sale in totals.
 */
export function toTicketRows(
  receipts: LoyverseReceipt[],
  ctx: { account_key: string; store_id: string; location_id: string | null; date: string },
): TicketRow[] {
  return receipts
    .filter((r) => r.receipt_number)
    .map((r) => ({
      account_key: ctx.account_key,
      store_id: ctx.store_id,
      location_id: ctx.location_id,
      date: ctx.date,
      receipt_number: r.receipt_number,
      time: bangkokTime(r.receipt_date ?? r.created_at),
      type: ticketTypeOf(r),
      total: Math.abs(r.total_money ?? 0),
      payments: (r.payments ?? []).map((p) => ({
        ...(p.payment_type_id ? { payment_type_id: p.payment_type_id } : {}),
        ...(p.name ? { name: p.name } : {}),
        ...(p.type ? { type: p.type } : {}),
        ...(typeof p.money_amount === "number" ? { money_amount: p.money_amount } : {}),
      })),
    }));
}
