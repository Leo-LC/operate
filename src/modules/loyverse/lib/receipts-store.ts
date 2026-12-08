/**
 * Stockage des reçus Loyverse : en-têtes dans `loyverse_receipts` (table
 * existante, partagée avec le rapprochement tickets/paiements) + lignes dans
 * `loyverse_receipt_items` (nouvelle table enfant, projection légère).
 *
 * L'onglet "Price Check" relit l'historique sans re-fetcher Loyverse :
 * `variant_name` porte l'option prix du ticket — "FULL PRICE(no drink)" /
 * "DISCOUNT(buy drink)".
 *
 * Best-effort côté sync : une échec d'upsert ne doit jamais faire échouer le
 * snapshot du jour (même garde-fou que loyverse_daily_sales). Le re-sync d'un
 * jour remplace les lignes de chaque ticket (purge puis réinsertion) pour ne
 * jamais laisser d'items orphelins quand le POS change un ticket.
 */

import type { getSupabaseServerClient } from "@/lib/supabase-server";
import type { LoyverseReceipt } from "@/modules/loyverse-sandbox/types";

export interface StoredReceiptLine {
  item_id: string | null;
  item_name: string;
  /** Variante POS — "FULL PRICE(no drink)" / "DISCOUNT(buy drink)" sur les tickets. */
  variant_name: string | null;
  quantity: number;
  unit_price: number;
  total_money: number;
}

export interface StoredReceiptRow {
  account_key: string;
  store_id: string;
  location_id: string | null;
  /** Date locale Bangkok (YYYY-MM-DD) du reçu. */
  date: string;
  receipt_number: string;
  /** HH:mm heure de Bangkok. */
  time: string;
  type: "SALE" | "REFUND" | "CANCELLED";
  /** Montant absolu (THB) — le signe est porté par `type`. */
  total: number;
  payments: LoyverseReceipt["payments"];
  /** Empereur ayant encaissé (monitoring équipes). */
  employee_id: string | null;
  /** Instant ISO du reçu (receipt_date ou created_at). */
  receipt_date: string | null;
  cancelled_at: string | null;
  line_items: StoredReceiptLine[];
}

function bangkokTime(iso: string | undefined): string {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" });
}

function receiptTypeOf(receipt: LoyverseReceipt): StoredReceiptRow["type"] {
  if (receipt.cancelled_at) return "CANCELLED";
  return receipt.receipt_type === "REFUND" ? "REFUND" : "SALE";
}

/**
 * Projette un reçu brut en ligne stockée, ou null si le reçu n'appartient pas
 * à (store, date) — le fetch par range peut ramener les reçus limitrophes.
 */
export function projectReceipt(
  receipt: LoyverseReceipt,
  accountKey: string,
  storeId: string,
  date: string,
  locationId: string | null,
): StoredReceiptRow | null {
  if (!receipt.receipt_number) return null;
  if (receipt.store_id && receipt.store_id !== storeId) return null;
  const receiptDate = receipt.receipt_date ?? receipt.created_at ?? null;
  // Date locale Bangkok du reçu — pas le slice ISO (UTC) : un reçu entre
  // minuit et 7h Bangkok tombe sur le jour UTC précédent et serait sinon
  // rejeté (voire perdu, hors range du jour précédent).
  const localDate = receiptDate
    ? new Date(receiptDate).toLocaleDateString("sv-SE", { timeZone: "Asia/Bangkok" })
    : "";
  if (localDate !== date) return null;

  const lines: StoredReceiptLine[] = (receipt.line_items ?? []).map((l) => {
    const qty = l.quantity ?? 0;
    const unit =
      l.unit_price != null && l.unit_price !== 0
        ? l.unit_price
        : l.price != null && l.price !== 0
          ? l.price
          : qty !== 0
            ? (l.total_money ?? 0) / qty
            : 0;
    return {
      item_id: l.item_id ?? null,
      item_name: l.item_name ?? "",
      variant_name: l.variant_name ?? null,
      quantity: qty,
      unit_price: Math.round(unit * 100) / 100,
      total_money: l.total_money ?? 0,
    };
  });

  return {
    account_key: accountKey,
    store_id: storeId,
    location_id: locationId,
    date,
    receipt_number: receipt.receipt_number,
    time: bangkokTime(receiptDate ?? undefined),
    type: receiptTypeOf(receipt),
    total: Math.abs(receipt.total_money ?? 0),
    payments: receipt.payments ?? [],
    employee_id: receipt.employee_id ?? null,
    receipt_date: receiptDate,
    cancelled_at: receipt.cancelled_at ?? null,
    line_items: lines,
  };
}

/** Reconstruit un reçu "brut" (shape Loyverse) à partir d'une ligne stockée. */
export function toLoyverseReceipt(row: StoredReceiptRow): LoyverseReceipt {  return {
    receipt_number: row.receipt_number,
    receipt_type: row.type === "REFUND" ? "REFUND" : "SALE",
    receipt_date: row.receipt_date ?? undefined,
    created_at: row.receipt_date ?? undefined,
    store_id: row.store_id,
    total_money: row.type === "REFUND" ? -row.total : row.total,
    cancelled_at: row.cancelled_at,
    employee_id: row.employee_id,
    payments: row.payments ?? [],
    line_items: row.line_items.map((l) => ({
      item_id: l.item_id ?? undefined,
      item_name: l.item_name,
      variant_name: l.variant_name ?? undefined,
      quantity: l.quantity,
      unit_price: l.unit_price,
      total_money: l.total_money,
    })),
  };
}

// ── Lecture ──────────────────────────────────────────────────────────────────

export interface StoredReceiptQuery {
  /** Un seul compte (receipts-audit, sandbox) — sinon tous. */
  accountKey?: string;
  storeIds?: string[];
  /** Dates Bangkok (YYYY-MM-DD), 1..n. */
  dates: string[];
}

/** DB header shape (loyverse_receipts row, sans les colonnes techniques). */
interface StoredHeaderRow {
  account_key: string;
  store_id: string;
  location_id: string | null;
  date: string;
  receipt_number: string;
  time: string;
  type: StoredReceiptRow["type"];
  total: number;
  payments: StoredReceiptRow["payments"];
  employee_id: string | null;
  receipt_date: string | null;
  cancelled_at: string | null;
}

interface StoredLineRow {
  account_key: string;
  store_id: string;
  date: string;
  receipt_number: string;
  line_index: number;
  item_id: string | null;
  item_name: string;
  variant_name: string | null;
  quantity: number;
  unit_price: number;
  total_money: number;
}

/**
 * Assemble headers + lignes en StoredReceiptRow[]. Pur : testable sans DB.
 * Les lignes d'un ticket absent du lot d'en-têtes sont ignorées (jamais observé —
 * les deux tables sont écrites dans le même run).
 */
export function groupStoredReceipts(headers: StoredHeaderRow[], lines: StoredLineRow[]): StoredReceiptRow[] {
  const linesByKey = new Map<string, StoredLineRow[]>();
  for (const l of lines) {
    const key = `${l.account_key}|${l.store_id}|${l.date}|${l.receipt_number}`;
    const arr = linesByKey.get(key);
    if (arr) arr.push(l);
    else linesByKey.set(key, [l]);
  }
  return headers.map((h) => {
    const key = `${h.account_key}|${h.store_id}|${h.date}|${h.receipt_number}`;
    const ls = (linesByKey.get(key) ?? [])
      .sort((a, b) => a.line_index - b.line_index)
      .map((l) => ({
        item_id: l.item_id,
        item_name: l.item_name,
        variant_name: l.variant_name,
        quantity: l.quantity,
        unit_price: l.unit_price,
        total_money: l.total_money,
      }));
    return {
      account_key: h.account_key,
      store_id: h.store_id,
      location_id: h.location_id,
      date: h.date,
      receipt_number: h.receipt_number,
      time: h.time,
      type: h.type,
      total: h.total,
      payments: h.payments,
      employee_id: h.employee_id,
      receipt_date: h.receipt_date,
      cancelled_at: h.cancelled_at,
      line_items: ls,
    };
  });
}

/**
 * Lit les tickets stockés (headers + lignes) — LA source unique des reçus côté
 * lecture. Tout ce qui auditait ou agrégeait en re-fetchant Loyverse lit ici :
 * day-tickets, ticket-detail, hourly, sandbox, preview (price-audit a son
 * propre lecture + cache).
 * Dates déjà filtrées côté SQL : les reçus limitrophes du fetch Loyverse
 * n'existent pas en base.
 */
export async function readStoredReceipts(
  supabase: SupabaseClient,
  q: StoredReceiptQuery,
): Promise<StoredReceiptRow[]> {
  if (q.dates.length === 0) return [];

  let hq = supabase
    .from("loyverse_receipts")
    .select("account_key, store_id, location_id, date, receipt_number, time, type, total, payments, employee_id, receipt_date, cancelled_at")
    .in("date", q.dates);
  if (q.accountKey) hq = hq.eq("account_key", q.accountKey);
  if (q.storeIds && q.storeIds.length > 0) hq = hq.in("store_id", q.storeIds);
  const { data: headers, error: hErr } = await hq;
  if (hErr) throw new Error(`loyverse_receipts read: ${hErr.message}`);
  if (!headers || headers.length === 0) return [];

  let lq = supabase
    .from("loyverse_receipt_items")
    .select("account_key, store_id, date, receipt_number, line_index, item_id, item_name, variant_name, quantity, unit_price, total_money")
    .in("date", q.dates);
  if (q.accountKey) lq = lq.eq("account_key", q.accountKey);
  if (q.storeIds && q.storeIds.length > 0) lq = lq.in("store_id", q.storeIds);
  const { data: lines, error: lErr } = await lq;
  if (lErr) throw new Error(`loyverse_receipt_items read: ${lErr.message}`);

  return groupStoredReceipts((headers ?? []) as StoredHeaderRow[], (lines ?? []) as StoredLineRow[]);
}

const CHUNK_SIZE = 150;

type SupabaseClient = ReturnType<typeof getSupabaseServerClient>;

/**
 * Upsert des en-têtes + des lignes de tickets, par tranche de reçus.
 *
 * Les en-têtes suivent la contrainte existante (account_key, store_id, date,
 * receipt_number) — un re-sync met à jour cancelled_at/type/total sans dupliquer.
 * Les lignes d'un ticket sont purgées puis réinsérées (ligne N = position dans
 * le reçu) : si le POS édite un ticket, l'ancien détail ne survit pas.
 */
export async function upsertReceiptRows(
  supabase: SupabaseClient,
  rows: StoredReceiptRow[],
  locationId?: string | null,
): Promise<void> {
  if (rows.length === 0) return;
  const now = new Date().toISOString();

  for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
    const chunk = rows.slice(i, i + CHUNK_SIZE);
    const headers = chunk.map((r) => ({
      account_key: r.account_key,
      store_id: r.store_id,
      location_id: r.location_id ?? locationId ?? null,
      date: r.date,
      receipt_number: r.receipt_number,
      time: r.time,
      type: r.type,
      total: r.total,
      payments: r.payments as unknown as never,
      employee_id: r.employee_id,
      receipt_date: r.receipt_date,
      cancelled_at: r.cancelled_at,
      fetched_at: now,
      updated_at: now,
    }));
    const { error: headerErr } = await supabase
      .from("loyverse_receipts")
      .upsert(headers as never, { onConflict: "account_key,store_id,date,receipt_number" });
    if (headerErr) throw new Error(`loyverse_receipts upsert: ${headerErr.message}`);

    const keys = chunk.map((r) => ({
      account_key: r.account_key,
      store_id: r.store_id,
      date: r.date,
      receipt_number: r.receipt_number,
    }));
    const { error: purgeErr } = await supabase
      .from("loyverse_receipt_items")
      .delete()
      .or(keys.map((k) => `and(account_key.eq.${k.account_key},store_id.eq.${k.store_id},date.eq.${k.date},receipt_number.eq.${k.receipt_number})`).join(","));
    if (purgeErr) throw new Error(`loyverse_receipt_items purge: ${purgeErr.message}`);

    const lineRows: Record<string, unknown>[] = [];
    for (const r of chunk) {
      r.line_items.forEach((l, lineIndex) => {
        lineRows.push({
          account_key: r.account_key,
          store_id: r.store_id,
          date: r.date,
          receipt_number: r.receipt_number,
          line_index: lineIndex,
          item_id: l.item_id,
          item_name: l.item_name,
          variant_name: l.variant_name,
          quantity: l.quantity,
          unit_price: l.unit_price,
          total_money: l.total_money,
          fetched_at: now,
          updated_at: now,
        });
      });
    }
    if (lineRows.length > 0) {
      const { error: lineErr } = await supabase.from("loyverse_receipt_items").upsert(lineRows as never, {
        onConflict: "account_key,store_id,date,receipt_number,line_index",
      });
      if (lineErr) throw new Error(`loyverse_receipt_items upsert: ${lineErr.message}`);
    }
  }
}
