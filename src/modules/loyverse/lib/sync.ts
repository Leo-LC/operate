import type { Account } from "@/lib/loyverse/accounts";
import { getAccountsAsync } from "@/lib/loyverse/accounts-server";
import { fetchCatalogWithCache } from "@/lib/loyverse/catalog-cache";
import { loyverseFetch, loyverseFetchAll, LoyverseApiError } from "@/lib/loyverse/client";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import { bangkokDates as getBangkokDates, bangkokToday as getBangkokToday } from "@/lib/dates";
import { aggregateReceipts, dateRangeForDay } from "@/modules/loyverse-sandbox/lib/aggregate-receipts";
import { getLocationIdForStoreAsync } from "./store-mapping";
import { planDatesForStore, taskKey, type SyncTaskKey } from "./sync-plan";
import { projectReceipt, upsertReceiptRows, type StoredReceiptRow } from "./receipts-store";
import { invalidatePriceAuditCache } from "./price-audit-cache";
import { normalizeName, type PriceBucket, type VariantBucket } from "./item-analysis";
import type { LoyverseReceipt, LoyverseStore } from "@/modules/loyverse-sandbox/types";
import { LOYVERSE_SYNC_CONCURRENCY } from "../config";
import type { SyncAllResult, SyncPerAccountResult, SyncPerStoreResult, SyncProgress } from "../types";

export type { SyncTaskKey };

export type LoyverseShiftRaw = Record<string, unknown> & { id: string; store_id?: string };

// Samui temporary POS fix — snacks = "A Snacks" (legacy) / "Animal food" (since Sept 2026) in Drinks, entries = "A ENTRY adult/child"
let samuiLocationIdsCache: Set<string> | null = null;
let samuiCacheAt = 0;
const SAMUI_CACHE_TTL_MS = 60_000;

export async function getSamuiLocationIds(supabase: ReturnType<typeof getSupabaseServerClient>): Promise<Set<string>> {
  const now = Date.now();
  if (samuiLocationIdsCache && now - samuiCacheAt < SAMUI_CACHE_TTL_MS) return samuiLocationIdsCache;
  try {
    const { data } = await supabase.from("locations").select("id, name, slug").or("name.ilike.%samui%,slug.ilike.%samui%");
    const ids = new Set<string>((data ?? []).map((r) => (r as { id: string }).id));
    samuiLocationIdsCache = ids;
    samuiCacheAt = now;
    return ids;
  } catch {
    return samuiLocationIdsCache ?? new Set();
  }
}

export function isSamuiStore(store: LoyverseStore, account: Account, locationId: string | null, samuiIds: Set<string>): boolean {
  if (locationId && samuiIds.has(locationId)) return true;
  const hay = `${store.name ?? ""} ${account.key ?? ""} ${store.id ?? ""}`.toLowerCase();
  if (hay.includes("samui")) return true;
  return false;
}

async function getMissingDatesForBackfill(): Promise<string[]> {
  const supabase = getSupabaseServerClient();
  const last30 = getBangkokDates(30);
  try {
    const [snapRes, shiftsRes, salesRes, itemsRes] = await Promise.all([
      supabase.from("loyverse_daily_snapshots").select("date").gte("date", last30[last30.length - 1]).lte("date", last30[0]),
      supabase.from("loyverse_shifts_raw").select("date").gte("date", last30[last30.length - 1]).lte("date", last30[0]),
      // prices_by_item vide = enrichissement "prix tapés" absent → date à re-fetcher
      supabase.from("loyverse_daily_sales").select("date, prices_by_item").gte("date", last30[last30.length - 1]).lte("date", last30[0]),
      // lignes de tickets absentes (onglet Price Check) → date à re-fetcher
      supabase.from("loyverse_receipt_items").select("date").gte("date", last30[last30.length - 1]).lte("date", last30[0]),
    ]);
    const existingSnap = new Set((snapRes.data ?? []).map((r) => r.date as string));
    const existingShifts = new Set((shiftsRes.data ?? []).map((r) => r.date as string));
    const existingItems = new Set((itemsRes.data ?? []).map((r) => r.date as string));
    const existingSales = new Set(
      (salesRes.data ?? [])
        .filter((r) => r.prices_by_item && Object.keys(r.prices_by_item).length > 0)
        .map((r) => r.date as string),
    );
    const missing = last30.filter((d) => !existingSnap.has(d) || !existingShifts.has(d) || !existingSales.has(d) || !existingItems.has(d));
    const mustInclude = getBangkokDates(2);
    for (const d of mustInclude) if (!missing.includes(d)) missing.push(d);
    return Array.from(new Set(missing)).sort().reverse().slice(0, 30);
  } catch {
    return getBangkokDates(2);
  }
}

function pLimit(concurrency: number): <T>(fn: () => Promise<T>) => Promise<T> {
  let active = 0;
  const queue: Array<() => void> = [];
  const next = () => {
    active--;
    if (queue.length > 0) {
      const fn = queue.shift()!;
      fn();
    }
  };
  return (<T>(fn: () => Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const run = () => {
        active++;
        fn()
          .then(resolve, reject)
          .finally(next);
      };
      if (active < concurrency) run();
      else queue.push(run);
    })) as <T>(fn: () => Promise<T>) => Promise<T>;
}

async function upsertSnapshot(
  supabase: ReturnType<typeof getSupabaseServerClient>,
  snapshot: {
    account_key: string;
    store_id: string;
    location_id: string | null;
    date: string;
    sales_drinks_ttc: number;
    sales_ticket_ttc: number;
    sales_snack_ttc: number;
    sales_merchandise_ttc: number;
    sales_card_surcharge: number;
    vat_amount: number;
    payment_cash: number;
    payment_qr: number;
    payment_credit_card: number;
    receipt_count: number;
    sale_count: number;
    refund_count: number;
    cancelled_count: number;
    revenue_total: number;
    snacks_sold: number;
    tickets_sold: number;
    drinks_sold: number;
    avg_ticket: number;
    unmapped_line_items: number;
    unmapped_payments: number;
  },
) {
  const { error } = await supabase.from("loyverse_daily_snapshots").upsert(
    {
      ...snapshot,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "account_key,store_id,date" },
  );
  if (error) throw error;
}

async function upsertShiftsRaw(
  supabase: ReturnType<typeof getSupabaseServerClient>,
  row: {
    account_key: string;
    store_id: string;
    location_id: string | null;
    date: string;
    shifts: LoyverseShiftRaw[];
  },
) {
  const { error } = await supabase.from("loyverse_shifts_raw").upsert(
    {
      account_key: row.account_key,
      store_id: row.store_id,
      location_id: row.location_id,
      date: row.date,
      shifts: row.shifts as unknown as never,
      shift_count: row.shifts.length,
      fetched_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
    { onConflict: "account_key,store_id,date" },
  );
  if (error) throw error;
}

async function syncShiftsForStoreDate(
  account: Account,
  storeId: string,
  date: string,
  supabase: ReturnType<typeof getSupabaseServerClient>,
  location_id: string | null,
): Promise<{ stored: boolean; shift_count: number; error?: string }> {
  const range = dateRangeForDay(date);
  try {
    const shifts = await loyverseFetchAll<LoyverseShiftRaw>(account, "/shifts", "shifts", {
      store_ids: storeId,
      created_at_min: range.created_at_min,
      created_at_max: range.created_at_max,
    });
    await upsertShiftsRaw(supabase, {
      account_key: account.key,
      store_id: storeId,
      location_id,
      date,
      shifts,
    });
    return { stored: true, shift_count: shifts.length };
  } catch (err) {
    const body = err instanceof LoyverseApiError ? (err.body ? ` ${JSON.stringify(err.body).slice(0, 300)}` : "") : "";
    const message = err instanceof LoyverseApiError ? `${err.message}${body} (${err.status})` : err instanceof Error ? err.message : String(err);
    return { stored: false, shift_count: 0, error: message };
  }
}

function computeSalesAggregates(
  receipts: LoyverseReceipt[],
  date: string,
  storeId: string,
  itemCategoryMap: Map<string, string | null>,
  categoryNames: Map<string, string>,
): {
  sales_by_category: { category_id: string | null; category_name: string; quantity: number; total_money: number }[];
  sales_by_item: { item_id: string | null; item_name: string; category_id: string | null; category_name: string | null; quantity: number; total_money: number }[];
  prices_by_item: Record<string, PriceBucket[]>;
  variants_by_item: Record<string, VariantBucket[]>;
} {
  const byCat = new Map<string, { category_id: string | null; category_name: string; quantity: number; total_money: number }>();
  const byItem = new Map<string, { item_id: string | null; item_name: string; category_id: string | null; category_name: string | null; quantity: number; total_money: number }>();
  // Prix tapés (merch prix libre etc.) : name normalisé → prix → { p, n, q, m }
  const pricesByNorm = new Map<string, { display: string; buckets: Map<number, PriceBucket> }>();
  // Modèles (variants Loyverse) : name normalisé → variant → { v, q, m }
  const variantsByNorm = new Map<string, { display: string; buckets: Map<string, VariantBucket> }>();
  for (const r of receipts) {
    const localDate = (r.receipt_date ?? r.created_at ?? "").slice(0, 10);
    if (localDate !== date) continue;
    if (r.store_id !== storeId) continue;
    if (r.cancelled_at) continue;
    const mult = r.receipt_type === "REFUND" ? -1 : 1;
    for (const line of r.line_items ?? []) {
      const qty = line.quantity ?? 0;
      const total = line.total_money ?? 0;
      const itemId = line.item_id ?? null;
      const categoryId = itemId ? (itemCategoryMap.get(itemId) ?? null) : null;
      const categoryName = categoryId ? (categoryNames.get(categoryId) ?? "Unknown") : line.item_name ? "Uncategorized" : "Unknown";
      const catKey = categoryId ?? `__uncat_${line.item_name ?? "unknown"}`;
      const catEntry = byCat.get(catKey);
      if (catEntry) {
        catEntry.quantity += qty * mult;
        catEntry.total_money += total * mult;
      } else {
        byCat.set(catKey, { category_id: categoryId, category_name: categoryName, quantity: qty * mult, total_money: total * mult });
      }
      const itemKey = itemId ?? `__name_${line.item_name ?? "unknown"}`;
      const itemEntry = byItem.get(itemKey);
      if (itemEntry) {
        itemEntry.quantity += qty * mult;
        itemEntry.total_money += total * mult;
      } else {
        byItem.set(itemKey, { item_id: itemId, item_name: line.item_name ?? "Unknown", category_id: categoryId, category_name: categoryId ? (categoryNames.get(categoryId) ?? null) : null, quantity: qty * mult, total_money: total * mult });
      }

      // Prix unitaire tapé — pour les articles prix libre, chaque vente porte son
      // unit_price (ou total/unité). Absolu : le prix tapé est toujours positif,
      // le REFUND ne signe que q/m (dédoublonné des remises négatives).
      const rawName = (line.item_name ?? "").trim();
      if (rawName) {
        const qtyAbs = Math.abs(qty) || 1;
        const unit =
          line.unit_price != null && line.unit_price !== 0
            ? Math.abs(line.unit_price)
            : Math.abs(total) / qtyAbs;
        const p = Math.round(unit * 100) / 100;
        let entry = pricesByNorm.get(normalizeName(rawName));
        if (!entry) {
          entry = { display: rawName, buckets: new Map() };
          pricesByNorm.set(normalizeName(rawName), entry);
        } else if (countUppercase(rawName) > countUppercase(entry.display)) {
          entry.display = rawName;
        }
        const bucket = entry.buckets.get(p) ?? { p, n: 0, q: 0, m: 0 };
        bucket.n += 1;
        bucket.q += qty * mult;
        bucket.m += total * mult;
        entry.buckets.set(p, bucket);

        // Variant (modèle) : on agrège sous le même article normalisé.
        const variantName = (line.variant_name ?? "").trim();
        if (variantName) {
          let ventry = variantsByNorm.get(normalizeName(rawName));
          if (!ventry) {
            ventry = { display: rawName, buckets: new Map() };
            variantsByNorm.set(normalizeName(rawName), ventry);
          } else if (countUppercase(rawName) > countUppercase(ventry.display)) {
            ventry.display = rawName;
          }
          const vbucket = ventry.buckets.get(variantName) ?? { v: variantName, q: 0, m: 0 };
          vbucket.q += qty * mult;
          vbucket.m += total * mult;
          ventry.buckets.set(variantName, vbucket);
        }
      }
    }
  }
  const sales_by_category = Array.from(byCat.values())
    .filter((c) => c.quantity !== 0 || c.total_money !== 0)
    .sort((a, b) => b.total_money - a.total_money);
  const sales_by_item = Array.from(byItem.values())
    .filter((c) => c.quantity !== 0 || c.total_money !== 0)
    .sort((a, b) => b.total_money - a.total_money);
  const prices_by_item: Record<string, PriceBucket[]> = {};
  for (const entry of Array.from(pricesByNorm.values())) {
    prices_by_item[entry.display] = Array.from(entry.buckets.values()).sort((a, b) => a.p - b.p) as PriceBucket[];
  }
  const variants_by_item: Record<string, VariantBucket[]> = {};
  for (const entry of Array.from(variantsByNorm.values())) {
    variants_by_item[entry.display] = Array.from(entry.buckets.values()).sort((a, b) => b.m - a.m) as VariantBucket[];
  }
  return { sales_by_category, sales_by_item, prices_by_item, variants_by_item };
}

function countUppercase(name: string): number {
  let n = 0;
  for (const c of name) if (c >= "A" && c <= "Z") n++;
  return n;
}

async function upsertDailySales(
  supabase: ReturnType<typeof getSupabaseServerClient>,
  row: { account_key: string; store_id: string; location_id: string | null; date: string; sales_by_category: unknown[]; sales_by_item: unknown[]; prices_by_item: Record<string, PriceBucket[]>; variants_by_item: Record<string, VariantBucket[]>; receipt_count: number },
) {
  const { error } = await supabase.from("loyverse_daily_sales").upsert(
    {
      account_key: row.account_key,
      store_id: row.store_id,
      location_id: row.location_id,
      date: row.date,
      sales_by_category: row.sales_by_category as unknown as never,
      sales_by_item: row.sales_by_item as unknown as never,
      prices_by_item: row.prices_by_item as unknown as never,
      variants_by_item: row.variants_by_item as unknown as never,
      receipt_count: row.receipt_count,
      fetched_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
    { onConflict: "account_key,store_id,date" },
  );
  if (error) throw error;
}

async function syncStoreDate(
  account: Account,
  storeId: string,
  date: string,
  catalog: Awaited<ReturnType<typeof fetchCatalogWithCache>>,
  supabase: ReturnType<typeof getSupabaseServerClient>,
  location_id: string | null,
  opts?: { isSamui?: boolean },
): Promise<SyncPerStoreResult> {
  const range = dateRangeForDay(date);

  try {
    const receipts = await loyverseFetchAll<LoyverseReceipt>(account, "/receipts", "receipts", {
      store_id: storeId,
      created_at_min: range.created_at_min,
      created_at_max: range.created_at_max,
    });

    const { proposed, challenges, meta } = aggregateReceipts(
      receipts,
      date,
      storeId,
      catalog.itemCategoryMap,
      catalog.categoryNames,
      { isSamui: opts?.isSamui ?? false },
    );

    const revenue_total =
      proposed.sales_drinks_ttc +
      proposed.sales_ticket_ttc +
      proposed.sales_snack_ttc +
      proposed.sales_merchandise_ttc +
      proposed.sales_card_surcharge;

    const ticketsSold = challenges.tickets_sold;
    const avg_ticket = ticketsSold > 0 ? revenue_total / ticketsSold : 0;

    const row = {
      account_key: account.key,
      store_id: storeId,
      location_id,
      date,
      sales_drinks_ttc: proposed.sales_drinks_ttc,
      sales_ticket_ttc: proposed.sales_ticket_ttc,
      sales_snack_ttc: proposed.sales_snack_ttc,
      sales_merchandise_ttc: proposed.sales_merchandise_ttc,
      sales_card_surcharge: proposed.sales_card_surcharge,
      vat_amount: proposed.vat_amount,
      payment_cash: proposed.payment_cash,
      payment_qr: proposed.payment_qr,
      payment_credit_card: proposed.payment_credit_card,
      receipt_count: meta.receipt_count,
      sale_count: meta.sale_count,
      refund_count: meta.refund_count,
      cancelled_count: meta.cancelled_count,
      revenue_total,
      snacks_sold: challenges.snacks_sold,
      tickets_sold: challenges.tickets_sold,
      drinks_sold: challenges.drinks_sold,
      avg_ticket,
      unmapped_line_items: meta.unmapped_line_items,
      unmapped_payments: meta.unmapped_payments,
    };

    await upsertSnapshot(supabase, row);

    // Dérivé sales by category/item + prix tapés — best-effort, ne fait pas échouer le snapshot
    try {
      const { sales_by_category, sales_by_item, prices_by_item, variants_by_item } = computeSalesAggregates(receipts, date, storeId, catalog.itemCategoryMap, catalog.categoryNames);
      await upsertDailySales(supabase, {
        account_key: account.key,
        store_id: storeId,
        location_id,
        date,
        sales_by_category,
        sales_by_item,
        prices_by_item,
        variants_by_item,
        receipt_count: meta.receipt_count,
      });
    } catch {
      // ignore — snapshot reste prioritaire
    }

    // Reçus stockés (onglet Price Check + rapprochement tickets/paiements) —
    // best-effort, même garde-fou que daily_sales : le snapshot reste prioritaire.
    try {
      const rows = receipts
        .map((r) => projectReceipt(r, account.key, storeId, date, location_id))
        .filter((r): r is StoredReceiptRow => r !== null);
      await upsertReceiptRows(supabase, rows, location_id);
      // Les reçus de la date viennent d'être réécrits : le cache du Price Check
      // ne doit plus servir l'ancienne réponse.
      invalidatePriceAuditCache(date);
    } catch {
      // ignore
    }

    return {
      store_id: storeId,
      location_id,
      date,
      snapshot: {
        id: "",
        account_key: row.account_key,
        store_id: row.store_id,
        location_id: row.location_id,
        date: row.date,
        sales_drinks_ttc: row.sales_drinks_ttc,
        sales_ticket_ttc: row.sales_ticket_ttc,
        sales_snack_ttc: row.sales_snack_ttc,
        sales_merchandise_ttc: row.sales_merchandise_ttc,
        sales_card_surcharge: row.sales_card_surcharge,
        vat_amount: row.vat_amount,
        payment_cash: row.payment_cash,
        payment_qr: row.payment_qr,
        payment_credit_card: row.payment_credit_card,
        receipt_count: row.receipt_count,
        sale_count: row.sale_count,
        refund_count: row.refund_count,
        cancelled_count: row.cancelled_count,
        revenue_total: row.revenue_total,
        snacks_sold: row.snacks_sold,
        tickets_sold: row.tickets_sold,
        drinks_sold: row.drinks_sold,
        avg_ticket: row.avg_ticket,
        unmapped_line_items: row.unmapped_line_items,
        unmapped_payments: row.unmapped_payments,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    };
  } catch (err) {
    const body = err instanceof LoyverseApiError ? (err.body ? ` ${JSON.stringify(err.body).slice(0, 500)}` : "") : "";
    const message = err instanceof LoyverseApiError ? `${err.message}${body} (${err.status})` : err instanceof Error ? err.message : String(err);
    return { store_id: storeId, location_id, date, snapshot: null, error: message };
  }
}

// ── Run bookkeeping: single-flight claim, heartbeat, progress, resume ────────

/**
 * Wall-time budget per pass. The runner stops cleanly at the deadline and
 * returns status "interrupted" with progress; the client re-POSTs with
 * resume=<run_id> to continue (done tasks are skipped via done_keys). This
 * keeps every request far below the 300s function timeout instead of letting
 * Vercel kill the lambda mid-run.
 */
export const SYNC_BUDGET_MS_DEFAULT = 240_000;

const HEARTBEAT_MS = 5_000;
/** A 'running' row whose heartbeat is older than this is dead (killed lambda). */
const HEARTBEAT_STALE_MS = 120_000;

export type SyncRunParams = {
  dates?: string[];
  days?: number;
  backfill?: boolean;
  force?: boolean;
  triggeredBy: "manual" | "cron";
};

type ClaimedRun = {
  id: string;
  params: SyncRunParams;
  doneKeys: Set<SyncTaskKey>;
  resumed: boolean;
};

/** Self-heal rows left in 'running' by a killed lambda (timeout, cold restart). */
export async function markStaleRunsInterrupted(supabase: ReturnType<typeof getSupabaseServerClient>): Promise<void> {
  const cutoff = new Date(Date.now() - HEARTBEAT_STALE_MS).toISOString();
  try {
    await supabase
      .from("loyverse_sync_runs")
      .update({
        status: "interrupted",
        finished_at: new Date().toISOString(),
        error: "Interrompue — exécution tuée (timeout) ou heartbeat expiré",
      })
      .eq("status", "running")
      .or(`heartbeat_at.lt.${cutoff},and(heartbeat_at.is.null,started_at.lt.${cutoff})`);
  } catch {
    // non-blocking: worst case the claim below fails and the caller reports busy
  }
}

/**
 * Claim a fresh run. The partial unique index (one 'running' row max) makes
 * this atomic across lambdas: on conflict we return null and the caller
 * answers 409 with the active run instead of starting a duplicate.
 */
async function claimNewRun(
  supabase: ReturnType<typeof getSupabaseServerClient>,
  params: SyncRunParams,
  accountsCount: number,
): Promise<ClaimedRun | null> {
  await markStaleRunsInterrupted(supabase);
  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from("loyverse_sync_runs")
    .insert({
      status: "running",
      triggered_by: params.triggeredBy,
      started_at: now,
      heartbeat_at: now,
      total_accounts: accountsCount,
      params: params as unknown as never,
    })
    .select("id")
    .single();
  if (error || !data) return null;
  return { id: data.id as string, params, doneKeys: new Set(), resumed: false };
}

/** Resume an interrupted/failed/completed run — guarded update, no double resume. */
async function claimResume(
  supabase: ReturnType<typeof getSupabaseServerClient>,
  runId: string,
): Promise<ClaimedRun | null> {
  await markStaleRunsInterrupted(supabase);
  const now = new Date().toISOString();
  const { data } = await supabase
    .from("loyverse_sync_runs")
    .update({ status: "running", heartbeat_at: now })
    .eq("id", runId)
    .neq("status", "running")
    .select("id, params, done_keys, triggered_by")
    .maybeSingle();
  if (!data) return null;
  const stored = (data.params ?? {}) as Partial<SyncRunParams>;
  return {
    id: data.id as string,
    params: { ...stored, triggeredBy: data.triggered_by === "cron" ? "cron" : "manual" },
    doneKeys: new Set(((data.done_keys ?? []) as string[]).map((k) => String(k))),
    resumed: true,
  };
}

async function readActiveRun(supabase: ReturnType<typeof getSupabaseServerClient>) {
  const { data } = await supabase
    .from("loyverse_sync_runs")
    .select("id, started_at, progress")
    .eq("status", "running")
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data) return null;
  return { id: data.id as string, started_at: (data.started_at as string) ?? null, progress: (data.progress ?? null) as SyncProgress | null };
}

async function flushRun(supabase: ReturnType<typeof getSupabaseServerClient>, runId: string, progress: SyncProgress, doneKeys: Set<SyncTaskKey>) {
  const now = new Date().toISOString();
  await supabase
    .from("loyverse_sync_runs")
    .update({
      heartbeat_at: now,
      total_tasks: progress.total_tasks,
      done_tasks: progress.done_tasks,
      error_tasks: progress.error_tasks,
      progress: progress as unknown as never,
      done_keys: Array.from(doneKeys) as unknown as never,
    })
    .eq("id", runId);
}

function makeFlusher(supabase: ReturnType<typeof getSupabaseServerClient>, runId: string, progress: SyncProgress, doneKeys: Set<SyncTaskKey>) {
  let last = 0;
  return async (force = false): Promise<void> => {
    if (!force && Date.now() - last < HEARTBEAT_MS) return;
    last = Date.now();
    try {
      await flushRun(supabase, runId, progress, doneKeys);
    } catch {
      // heartbeat is best-effort; never fail the sync over it
    }
  };
}

// ── Planning ─────────────────────────────────────────────────────────────────

type PlannedAccount = {
  account: Account;
  storeIds: string[];
  catalog: Awaited<ReturnType<typeof fetchCatalogWithCache>> | null;
  error?: string;
  tasks: SyncTask[];
};

type SyncTask = {
  account: Account;
  storeId: string;
  locationId: string | null;
  date: string;
  isSamui: boolean;
};

async function planAccount(
  account: Account,
  dates: string[],
  supabase: ReturnType<typeof getSupabaseServerClient>,
  samuiIds: Set<string>,
  opts: { force: boolean; manualExplicit: boolean; bangkokToday: string },
): Promise<PlannedAccount> {
  try {
    const storesData = await loyverseFetch<{ stores: LoyverseStore[] }>(account, "/stores", { limit: 50 });
    const stores = storesData.stores ?? [];
    if (stores.length === 0) {
      return { account, storeIds: [], catalog: null, tasks: [], error: "No stores returned for account" };
    }

    let catalog: PlannedAccount["catalog"];
    try {
      catalog = await fetchCatalogWithCache(account);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { account, storeIds: stores.map((s) => s.id), catalog: null, tasks: [], error: `Catalog fetch failed: ${msg}` };
    }

    const tasks: SyncTask[] = [];
    for (const store of stores) {
      const location_id = await getLocationIdForStoreAsync(store.id, account.key);
      const isSamui = isSamuiStore(store, account, location_id, samuiIds);

      let datesForStore = dates;
      if (!opts.manualExplicit && !opts.force) {
        try {
          const [snapRes, shiftsRes, salesRes, receiptsRes] = await Promise.all([
            supabase
              .from("loyverse_daily_snapshots")
              .select("date")
              .eq("account_key", account.key)
              .eq("store_id", store.id)
              .in("date", dates),
            supabase
              .from("loyverse_shifts_raw")
              .select("date")
              .eq("account_key", account.key)
              .eq("store_id", store.id)
              .in("date", dates),
            // prices_by_item vide = enrichissement "prix tapés" absent → date à re-fetcher
            supabase
              .from("loyverse_daily_sales")
              .select("date, prices_by_item")
              .eq("account_key", account.key)
              .eq("store_id", store.id)
              .in("date", dates),
            // reçus non stockés (onglet Price Check) → date à re-fetcher
            supabase
              .from("loyverse_receipts")
              .select("date")
              .eq("account_key", account.key)
              .eq("store_id", store.id)
              .in("date", dates),
          ]);
          const existingSnapSet = new Set((snapRes.data ?? []).map((r) => r.date as string));
          const existingShiftSet = new Set((shiftsRes.data ?? []).map((r) => r.date as string));
          const existingReceiptSet = new Set((receiptsRes.data ?? []).map((r) => r.date as string));
          const existingSalesSet = new Set(
            (salesRes.data ?? [])
              .filter((r) => r.prices_by_item && Object.keys(r.prices_by_item).length > 0)
              .map((r) => r.date as string),
          );

          datesForStore = planDatesForStore({
            requestedDates: dates,
            bangkokToday: opts.bangkokToday,
            force: opts.force,
            manualExplicit: opts.manualExplicit,
            existingSnap: existingSnapSet,
            existingShifts: existingShiftSet,
            existingSales: existingSalesSet,
            existingReceipts: existingReceiptSet,
          });

          // Store migration guard: when this (account, store) pair is new
          // (e.g. Pattaya switched to a new Loyverse account with a different
          // store_id), the 7d catch-up above would duplicate history — the
          // old store's rows for the same location_id are still in DB and
          // downstream aggregates (challenges, accounting) sum by
          // location_id across stores. So drop backfill dates already
          // covered by ANY store for this location (today always refreshes).
          if (location_id && datesForStore.length > dates.length) {
            try {
              const range = [...datesForStore].sort();
              const { data: covered } = await supabase
                .from("loyverse_daily_snapshots")
                .select("date")
                .eq("location_id", location_id)
                .gte("date", range[0])
                .lte("date", range[range.length - 1]);
              const coveredSet = new Set((covered ?? []).map((r) => r.date as string));
              // Exclude the current store's own rows from the guard — those
              // are legitimately re-synced, not duplicates.
              for (const d of Array.from(existingSnapSet)) coveredSet.delete(d);
              const filtered = datesForStore.filter(
                (d) => d === opts.bangkokToday || !coveredSet.has(d),
              );
              datesForStore = filtered.length > 0 ? filtered : [opts.bangkokToday];
            } catch {
              // non-blocking: keep the computed dates on lookup failure
            }
          }
        } catch {
          datesForStore = dates;
        }
      }

      for (const date of datesForStore) {
        tasks.push({ account, storeId: store.id, locationId: location_id, date, isSamui });
      }
    }

    return { account, storeIds: stores.map((s) => s.id), catalog, tasks };
  } catch (err) {
    const message = err instanceof LoyverseApiError ? `${err.message} (${err.status})` : err instanceof Error ? err.message : String(err);
    return { account, storeIds: [], catalog: null, tasks: [], error: message };
  }
}

/** One (account, store, date) unit: receipts + shifts fetched concurrently, then upserts. */
async function runStoreDateTask(
  task: SyncTask,
  catalog: NonNullable<PlannedAccount["catalog"]>,
  supabase: ReturnType<typeof getSupabaseServerClient>,
): Promise<SyncPerStoreResult> {
  const [storeRes, shiftRes] = await Promise.all([
    syncStoreDate(task.account, task.storeId, task.date, catalog, supabase, task.locationId, { isSamui: task.isSamui }),
    syncShiftsForStoreDate(task.account, task.storeId, task.date, supabase, task.locationId),
  ]);
  if (shiftRes.error) {
    storeRes.error = [storeRes.error, `shifts: ${shiftRes.error}`].filter(Boolean).join(" | ");
  }
  return storeRes;
}

// ── Orchestrator ─────────────────────────────────────────────────────────────

export async function syncAllLoyverse(opts?: {
  triggeredBy?: "manual" | "cron";
  dates?: string[];
  days?: number;
  backfill?: boolean;
  force?: boolean;
  /** Resume this run (returns "interrupted" passes) — skips tasks in its done_keys. */
  resume?: string;
  /** Wall-time budget for this pass. Default SYNC_BUDGET_MS_DEFAULT. */
  budgetMs?: number;
}): Promise<SyncAllResult> {
  const budgetMs = opts?.budgetMs ?? SYNC_BUDGET_MS_DEFAULT;
  const started_at = new Date().toISOString();
  const startMs = Date.now();
  const supabase = getSupabaseServerClient();

  const accounts = await getAccountsAsync();
  if (accounts.length === 0) {
    throw new LoyverseApiError("No Loyverse accounts configured (table loyverse_accounts or LOYVERSE_ACCOUNTS env)", 503);
  }

  // 1. Claim: fresh run, or resume an interrupted one. If another run is
  //    active (DB-enforced single-flight) answer "running" — the client polls
  //    and retries instead of stacking a duplicate sync.
  let claimed: ClaimedRun | null;
  if (opts?.resume) {
    claimed = await claimResume(supabase, opts.resume);
    if (!claimed) {
      const active = await readActiveRun(supabase);
      throw new LoyverseApiError(
        active ? `Sync déjà en cours (${active.id})` : `Sync run ${opts.resume} introuvable ou déjà actif`,
        active ? 409 : 404,
      );
    }
  } else {
    claimed = await claimNewRun(
      supabase,
      {
        dates: opts?.dates,
        days: opts?.days,
        backfill: opts?.backfill,
        force: opts?.force,
        triggeredBy: opts?.triggeredBy ?? "manual",
      },
      accounts.length,
    );
    if (!claimed) {
      const active = await readActiveRun(supabase);
      return {
        run_id: active?.id ?? "",
        status: "running",
        triggered_by: opts?.triggeredBy ?? "manual",
        started_at: active?.started_at ?? started_at,
        finished_at: started_at,
        duration_ms: 0,
        total_snapshots: 0,
        per_account: [],
        error: null,
        progress: active?.progress ?? undefined,
      };
    }
  }

  // 2. Resolve the date window (stored params on resume).
  const params = claimed.params;
  let dates = params.dates;
  if (!dates && params.days) {
    dates = getBangkokDates(Math.min(30, Math.max(1, params.days)));
  }
  if (!dates && params.backfill) {
    // Backfill: find missing dates in last 30d (J..J-29) per DB, else sync those missing
    dates = await getMissingDatesForBackfill();
  }
  if (!dates) dates = getBangkokDates(2);
  const finalDates = dates ?? getBangkokDates(2);

  // 3. Plan: (account, store, date) tasks, filtered by what the DB already has.
  const deadMs = Date.now() + budgetMs;
  const bangkokToday = getBangkokToday();
  const samuiIds = await getSamuiLocationIds(supabase);
  const manualExplicit = params.triggeredBy === "manual" && finalDates.length <= 5;
  const accountLimit = pLimit(LOYVERSE_SYNC_CONCURRENCY);
  const planned = await Promise.all(
    accounts.map((acc) => accountLimit(() => planAccount(acc, finalDates, supabase, samuiIds, { force: params.force === true, manualExplicit, bangkokToday }))),
  );

  // Resume guard: drop tasks already completed in an earlier pass — required
  // for force runs (planning re-includes everything) so each pass makes
  // forward progress instead of redoing the same work until the budget dies.
  if (claimed.doneKeys.size > 0) {
    for (const p of planned) {
      p.tasks = p.tasks.filter((t) => !claimed.doneKeys.has(taskKey(p.account.key, t.storeId, t.date)));
    }
  }

  // 4. Progress bookkeeping. done_tasks spans passes (resume), so a resumed
  //    run starts where the previous one stopped instead of from zero.
  const progress: SyncProgress = {
    total_tasks: claimed.doneKeys.size + planned.reduce((s, p) => s + p.tasks.length, 0),
    done_tasks: claimed.doneKeys.size,
    error_tasks: 0,
    accounts: planned.map((p) => ({ key: p.account.key, total: p.tasks.length, done: 0, errors: 0, snapshots: 0 })),
  };
  // Accumulator for done task keys — carried over from previous passes and
  // flushed to the run row so a resume (even with force) skips finished work.
  const allDoneKeys = claimed.doneKeys;
  const flusher = makeFlusher(supabase, claimed.id, progress, allDoneKeys);
  const heartbeatTimer = setInterval(() => {
    void flusher();
  }, HEARTBEAT_MS);

  // 5. Process: one concurrency limiter per account (≤3 units in flight per
  //    token — Loyverse rate limits are per token; accounts run in parallel).
  //    Each unit fetches receipts + shifts concurrently, then upserts.
  //    Replaces the old strictly serial stores×dates loop that could not
  //    finish inside the function timeout.
  let skipped = 0;
  const per_account: SyncPerAccountResult[] = planned.map((p) => ({
    account_key: p.account.key,
    stores_attempted: p.storeIds.length,
    snapshots_upserted: 0,
    per_store: [],
    error: p.error,
    duration_ms: 0,
  }));

  try {
    await Promise.all(
      planned.map((p, idx) => {
        const result = per_account[idx];
        const acct = progress.accounts[idx];
        const limit = pLimit(3);
        return Promise.all(
          p.tasks.map((task) =>
            limit(async () => {
              // Budget guard: stop scheduling new work at the deadline — the
              // pass ends with status "interrupted" and the client resumes.
              if (Date.now() >= deadMs) {
                skipped++;
                return;
              }
              const res = await runStoreDateTask(task, p.catalog!, supabase);
              allDoneKeys.add(taskKey(p.account.key, task.storeId, task.date));
              progress.done_tasks++;
              if (acct) acct.done++;
              result.per_store.push(res);
              if (res.snapshot) {
                result.snapshots_upserted++;
                if (acct) acct.snapshots++;
              }
              if (res.error) {
                progress.error_tasks++;
                if (acct) acct.errors++;
              }
              await flusher();
            }),
          ),
        );
      }),
    );
  } finally {
    clearInterval(heartbeatTimer);
    await flusher(true);
  }

  // 6. Collect results & finalize.
  for (const r of per_account) r.duration_ms = Date.now() - startMs;

  const interrupted = skipped > 0 || Date.now() >= deadMs;
  const total_snapshots = per_account.reduce((s, a) => s + a.snapshots_upserted, 0);
  const total_stores = per_account.reduce((s, a) => s + a.stores_attempted, 0);
  const hasErrors = per_account.some((a) => a.error) || progress.error_tasks > 0;
  const status: SyncAllResult["status"] = interrupted ? "interrupted" : hasErrors && total_snapshots === 0 ? "failed" : "completed";
  const error = interrupted
    ? `Budget de ${Math.round(budgetMs / 1000)}s atteint — ${skipped} tâche(s) restante(s). Relancer pour reprendre (les tâches déjà faites sont ignorées).`
    : hasErrors
      ? per_account
          .filter((a) => a.error)
          .map((a) => `${a.account_key}: ${a.error}`)
          .join("; ")
      : null;

  const finished_at = new Date().toISOString();
  const duration_ms = Date.now() - startMs;

  await supabase
    .from("loyverse_sync_runs")
    .update({
      status,
      finished_at,
      duration_ms,
      total_accounts: accounts.length,
      total_stores,
      total_snapshots,
      per_account: per_account.map((a) => ({
        account_key: a.account_key,
        stores: a.stores_attempted,
        snapshots: a.snapshots_upserted,
        error: a.error,
      })) as unknown as never,
      error,
      total_tasks: progress.total_tasks,
      done_tasks: progress.done_tasks,
      error_tasks: progress.error_tasks,
      progress: progress as unknown as never,
      done_keys: Array.from(allDoneKeys) as unknown as never,
      heartbeat_at: finished_at,
    })
    .eq("id", claimed.id);

  return {
    run_id: claimed.id,
    status,
    triggered_by: params.triggeredBy,
    started_at,
    finished_at,
    duration_ms,
    total_snapshots,
    per_account,
    error,
    progress,
  };
}

