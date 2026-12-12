import type { Account } from "@/lib/loyverse/accounts";
import { getAccountsAsync } from "@/lib/loyverse/accounts-server";
import { fetchCatalogWithCache } from "@/lib/loyverse/catalog-cache";
import { loyverseFetch, loyverseFetchAll, LoyverseApiError } from "@/lib/loyverse/client";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import { bangkokDates as getBangkokDates } from "@/lib/dates";
import { aggregateReceipts, dateRangeForDay } from "@/modules/loyverse-sandbox/lib/aggregate-receipts";
import { getLocationIdForStoreAsync } from "./store-mapping";
import { projectReceipt, upsertReceiptRows, type StoredReceiptRow } from "./receipts-store";
import { invalidatePriceAuditCache } from "./price-audit-cache";
import { normalizeName, type PriceBucket, type VariantBucket } from "./item-analysis";
import type { LoyverseReceipt, LoyverseStore } from "@/modules/loyverse-sandbox/types";
import { LOYVERSE_SYNC_CONCURRENCY } from "../config";
import type { SyncAllResult, SyncPerAccountResult, SyncPerStoreResult } from "../types";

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

function pLimit<T>(concurrency: number) {
  let active = 0;
  const queue: Array<() => void> = [];
  const next = () => {
    active--;
    if (queue.length > 0) {
      const fn = queue.shift()!;
      fn();
    }
  };
  return (fn: () => Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const run = () => {
        active++;
        fn()
          .then(resolve, reject)
          .finally(next);
      };
      if (active < concurrency) run();
      else queue.push(run);
    });
}

async function upsertSnapshot(
  supabase: ReturnType<typeof getSupabaseServerClient>,
  snapshot: {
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
      proposed.sales_drinks_net +
      proposed.sales_ticket_net +
      proposed.sales_snack_net +
      proposed.sales_goodies_net +
      proposed.sales_card_surcharge;

    const ticketsSold = challenges.tickets_sold;
    const avg_ticket = ticketsSold > 0 ? revenue_total / ticketsSold : 0;

    const row = {
      account_key: account.key,
      store_id: storeId,
      location_id,
      date,
      sales_drinks_net: proposed.sales_drinks_net,
      sales_ticket_net: proposed.sales_ticket_net,
      sales_snack_net: proposed.sales_snack_net,
      sales_goodies_net: proposed.sales_goodies_net,
      sales_card_surcharge: proposed.sales_card_surcharge,
      vat_7: proposed.vat_7,
      payment_cash: proposed.payment_cash,
      payment_scan: proposed.payment_scan,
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
        sales_drinks_net: row.sales_drinks_net,
        sales_ticket_net: row.sales_ticket_net,
        sales_snack_net: row.sales_snack_net,
        sales_goodies_net: row.sales_goodies_net,
        sales_card_surcharge: row.sales_card_surcharge,
        vat_7: row.vat_7,
        payment_cash: row.payment_cash,
        payment_scan: row.payment_scan,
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

async function syncAccount(
  account: Account,
  dates: string[],
  supabase: ReturnType<typeof getSupabaseServerClient>,
  triggeredBy: "manual" | "cron" = "cron",
  opts?: { force?: boolean },
): Promise<SyncPerAccountResult> {
  const start = Date.now();
  try {
    const storesData = await loyverseFetch<{ stores: LoyverseStore[] }>(account, "/stores", { limit: 50 });
    const stores = storesData.stores ?? [];
    if (stores.length === 0) {
      return {
        account_key: account.key,
        stores_attempted: 0,
        snapshots_upserted: 0,
        per_store: [],
        error: "No stores returned for account",
        duration_ms: Date.now() - start,
      };
    }

    let catalog;
    try {
      catalog = await fetchCatalogWithCache(account);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        account_key: account.key,
        stores_attempted: stores.length,
        snapshots_upserted: 0,
        per_store: [],
        error: `Catalog fetch failed: ${msg}`,
        duration_ms: Date.now() - start,
      };
    }

    const per_store: SyncPerStoreResult[] = [];
    let snapshots_upserted = 0;
    const bangkokToday = getBangkokDates(1)[0];
    const samuiIds = await getSamuiLocationIds(supabase);

    for (const store of stores) {
      const location_id = await getLocationIdForStoreAsync(store.id, account.key);
      const isSamui = isSamuiStore(store, account, location_id, samuiIds);

      let datesForStore = dates;
      const isManualExplicitDates = triggeredBy === "manual" && dates.length <= 5;
      if (!isManualExplicitDates && !opts?.force) {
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

          // Store looks stale for the requested dates → catch up. Capped at
          // 7 days: stores are synced at least daily (Sales > Overview), so a
          // 30-day expansion only made routine runs take minutes. Longer gaps
          // are handled by the DB-driven backfill (missing dates in the last
          // 30 days) or a retro `since=` run.
          if ((existingShiftSet.size === 0 || existingSalesSet.size === 0) && dates.length <= 2) {
            const backfill = getBangkokDates(7);
            const extra = backfill.filter((d) => !dates.includes(d));
            datesForStore = [...dates, ...extra];
          } else if (existingSnapSet.size === 0 && dates.length <= 2) {
            const backfill = getBangkokDates(7);
            const extra = backfill.filter((d) => !dates.includes(d));
            datesForStore = [...dates, ...extra];
          } else {
            datesForStore = dates.filter((d) => {
              if (d === bangkokToday) return true;
              return !existingSnapSet.has(d) || !existingShiftSet.has(d) || !existingSalesSet.has(d) || !existingReceiptSet.has(d);
            });
            if (datesForStore.length === 0) datesForStore = [bangkokToday];
          }

          // Store migration guard: when this (account, store) pair is new
          // (e.g. Pattaya switched to a new Loyverse account with a different
          // store_id), the 30d backfill above would duplicate history — the
          // old store's rows for the same location_id are still in DB and
          // downstream aggregates (challenges, accounting) sum by
          // location_id across stores. So drop backfill dates already
          // covered by ANY store for this location (today always refreshes).
          if (location_id && datesForStore.length > dates.length) {
            try {
              const range = datesForStore.length > 0 ? [...datesForStore].sort() : [];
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
                (d) => d === bangkokToday || !coveredSet.has(d)
              );
              datesForStore = filtered.length > 0 ? filtered : [bangkokToday];
            } catch {
              // non-blocking: keep the computed dates on lookup failure
            }
          }
        } catch {
          datesForStore = dates;
        }
      }

      for (const date of datesForStore) {
        const res = await syncStoreDate(account, store.id, date, catalog, supabase, location_id, { isSamui });
        per_store.push(res);
        if (res.snapshot) snapshots_upserted++;
        const shiftRes = await syncShiftsForStoreDate(account, store.id, date, supabase, location_id);
        if (shiftRes.error) {
          const target = per_store[per_store.length - 1];
          if (target) target.error = [target.error, `shifts: ${shiftRes.error}`].filter(Boolean).join(" | ");
        }
      }
    }

    return {
      account_key: account.key,
      stores_attempted: stores.length,
      snapshots_upserted,
      per_store,
      duration_ms: Date.now() - start,
    };
  } catch (err) {
    const message = err instanceof LoyverseApiError ? `${err.message} (${err.status})` : err instanceof Error ? err.message : String(err);
    return {
      account_key: account.key,
      stores_attempted: 0,
      snapshots_upserted: 0,
      per_store: [],
      error: message,
      duration_ms: Date.now() - start,
    };
  }
}

export async function syncAllLoyverse(opts?: {
  triggeredBy?: "manual" | "cron";
  dates?: string[];
  days?: number;
  backfill?: boolean;
  force?: boolean;
}): Promise<SyncAllResult> {
  const triggeredBy = opts?.triggeredBy ?? "manual";
  let dates = opts?.dates;
  if (!dates && opts?.days) {
    dates = getBangkokDates(Math.min(30, Math.max(1, opts.days)));
  }
  if (!dates && opts?.backfill) {
    // Backfill: find missing dates in last 30d (J..J-29) per DB, else sync those missing
    dates = await getMissingDatesForBackfill();
  }
  if (!dates) dates = getBangkokDates(2);
  const started_at = new Date().toISOString();
  const startMs = Date.now();
  const supabase = getSupabaseServerClient();

  const accounts = await getAccountsAsync();
  if (accounts.length === 0) {
    throw new LoyverseApiError("No Loyverse accounts configured (table loyverse_accounts or LOYVERSE_ACCOUNTS env)", 503);
  }

  // Insert running row
  const { data: runRow, error: insertErr } = await supabase
    .from("loyverse_sync_runs")
    .insert({
      status: "running",
      triggered_by: triggeredBy,
      started_at,
      total_accounts: accounts.length,
    })
    .select("id")
    .single();

  if (insertErr || !runRow) {
    throw new Error(`Failed to create sync run: ${insertErr?.message ?? "no id"}`);
  }

  const run_id = runRow.id as string;

  const limit = pLimit<SyncPerAccountResult>(LOYVERSE_SYNC_CONCURRENCY);
  const finalDates = dates ?? getBangkokDates(2);
  const per_account = await Promise.all(accounts.map((acc) => limit(() => syncAccount(acc, finalDates, supabase, triggeredBy, { force: opts?.force } ))));

  const total_snapshots = per_account.reduce((s, a) => s + a.snapshots_upserted, 0);
  const total_stores = per_account.reduce((s, a) => s + a.stores_attempted, 0);
  const hasErrors = per_account.some((a) => a.error);
  const finished_at = new Date().toISOString();
  const duration_ms = Date.now() - startMs;
  const status = hasErrors && total_snapshots === 0 ? "failed" : "completed";
  const error = hasErrors
    ? per_account
        .filter((a) => a.error)
        .map((a) => `${a.account_key}: ${a.error}`)
        .join("; ")
    : null;

  const per_account_json = per_account.map((a) => ({
    account_key: a.account_key,
    stores: a.stores_attempted,
    snapshots: a.snapshots_upserted,
    error: a.error,
  }));

  await supabase
    .from("loyverse_sync_runs")
    .update({
      status,
      finished_at,
      duration_ms,
      total_accounts: accounts.length,
      total_stores,
      total_snapshots,
      per_account: per_account_json,
      error,
    })
    .eq("id", run_id);

  return {
    run_id,
    status,
    triggered_by: triggeredBy,
    started_at,
    finished_at,
    duration_ms,
    total_snapshots,
    per_account,
    error,
  };
}
