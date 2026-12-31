import { NextResponse } from "next/server";
import { errorMessage } from "@/lib/utils";
import { getAccountsAsync } from "@/lib/loyverse/accounts-server";
import { fetchCatalogWithCache } from "@/lib/loyverse/catalog-cache";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import type { LoyverseReceipt, LoyverseStore } from "@/modules/loyverse-sandbox/types";
import { requireLoyverseOwner } from "@/modules/loyverse/lib/guard";
import { auditReceipts } from "@/modules/loyverse/lib/receipts-audit";
import { resumeShop, type PriceAuditResponse, type ShopPriceSummary } from "@/modules/loyverse/lib/price-audit";
import { toLoyverseReceipt, type StoredReceiptLine, type StoredReceiptRow } from "@/modules/loyverse/lib/receipts-store";
import { getSamuiLocationIds, isSamuiStore } from "@/modules/loyverse/lib/sync";
import { getLocationIdForStoreAsync } from "@/modules/loyverse/lib/store-mapping";
import { getCachedPriceAudit, setCachedPriceAudit } from "@/modules/loyverse/lib/price-audit-cache";
import { fetchAllPages } from "@/lib/supabase-pages";

// Contrôle prix par shop pour une journée (onglet "Price Check", owner-only).
// Les reçus sont lus dans loyverse_receipts (stockés à chaque sync) — aucun
// appel Loyverse live : le bouton "Sync Loyverse" de l'UI rafraîchit d'abord
// la table, puis lit ce endpoint.

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

type ReceiptRow = StoredReceiptRow & { updated_at: string };

export async function GET(request: Request) {
  const guard = await requireLoyverseOwner();
  if (!guard.ok) return guard.response;

  const url = new URL(request.url);
  const date = url.searchParams.get("date") ?? "";
  if (!DATE_RE.test(date)) {
    return NextResponse.json({ error: "Invalid date" }, { status: 400 });
  }

  // Cache : la réponse d'une date ne change que quand la sync réécrit les
  // reçus (invalidation dans syncStoreDate). `fresh=1` la contourne.
  const fresh = url.searchParams.get("fresh") === "1";
  if (!fresh) {
    const cached = getCachedPriceAudit(date);
    if (cached) return NextResponse.json(cached);
  }

  try {
    const supabase = getSupabaseServerClient();
    const [headers, items, accounts, samuiIds] = await Promise.all([
      fetchAllPages((from, to) =>
        supabase
          .from("loyverse_receipts")
          .select(
            "account_key, store_id, date, receipt_number, type, cancelled_at, receipt_date, employee_id, total, payments, updated_at",
          )
          .eq("date", date)
          .order("receipt_date", { ascending: true })
          .range(from, to),
      ),
      fetchAllPages((from, to) =>
        supabase
          .from("loyverse_receipt_items")
          .select(
            "account_key, store_id, date, receipt_number, line_index, item_id, item_name, variant_name, quantity, unit_price, total_money",
          )
          .eq("date", date)
          .order("line_index", { ascending: true })
          .range(from, to),
      ),
      getAccountsAsync(),
      getSamuiLocationIds(supabase),
    ]);

    type HeaderRow = Omit<ReceiptRow, "line_items">;
    const headerRows = headers as unknown as HeaderRow[];
    const itemRows = items as unknown as (StoredReceiptLine & {
      account_key: string;
      store_id: string;
      date: string;
      receipt_number: string;
    })[];

    const linesByReceipt = new Map<string, StoredReceiptLine[]>();
    for (const item of itemRows) {
      const key = `${item.account_key}|${item.store_id}|${item.date}|${item.receipt_number}`;
      const arr = linesByReceipt.get(key) ?? [];
      arr.push({
        item_id: item.item_id ?? null,
        item_name: item.item_name,
        variant_name: item.variant_name ?? null,
        quantity: Number(item.quantity ?? 0),
        unit_price: Number(item.unit_price ?? 0),
        total_money: Number(item.total_money ?? 0),
      });
      linesByReceipt.set(key, arr);
    }
    // `total` est numeric côté PostgREST (revient en string) → number.
    const rows: ReceiptRow[] = headerRows.map((h) => ({
      ...h,
      total: Number(h.total ?? 0),
      receipt_type: h.type,
      line_items: linesByReceipt.get(`${h.account_key}|${h.store_id}|${h.date}|${h.receipt_number}`) ?? [],
    }));

    const accountMap = new Map(accounts.map((a) => [a.key, a]));
    const rowsByAccount = new Map<string, ReceiptRow[]>();
    for (const row of rows) {
      const arr = rowsByAccount.get(row.account_key);
      if (arr) arr.push(row);
      else rowsByAccount.set(row.account_key, [row]);
    }
    // Tous les shops actifs + tout compte encore présent dans les données —
    // une case par shop, même sans ticket ce jour-là.
    const keys = Array.from(new Set([...accounts.map((a) => a.key), ...Array.from(rowsByAccount.keys())])).sort();

    const shops: ShopPriceSummary[] = [];
    for (const key of keys) {
      const account = accountMap.get(key) ?? null;
      const label = account?.label ?? key;
      const accountRows = rowsByAccount.get(key) ?? [];

      let itemCategoryMap = new Map<string, string | null>();
      let categoryNames = new Map<string, string>();
      if (account) {
        try {
          const catalog = await fetchCatalogWithCache(account);
          itemCategoryMap = catalog.itemCategoryMap;
          categoryNames = catalog.categoryNames;
        } catch {
          // catalogue indisponible → buckets résolus par nom d'article seul
        }
      }

      const rowsByStore = new Map<string, ReceiptRow[]>();
      for (const row of accountRows) {
        const arr = rowsByStore.get(row.store_id);
        if (arr) arr.push(row);
        else rowsByStore.set(row.store_id, [row]);
      }

      const audited = [];
      for (const [storeId, storeRows] of Array.from(rowsByStore.entries())) {
        const receipts: LoyverseReceipt[] = storeRows.map(toLoyverseReceipt);
        const locationId = account ? await getLocationIdForStoreAsync(storeId, account.key) : null;
        // Le nom de store n'est pas stocké : account.key + location couvrent
        // le cas Samui (clé de compte "samui" / location "Samui").
        const synthStore: LoyverseStore = { id: storeId, name: "" };
        const isSamui = account
          ? isSamuiStore(synthStore, account, locationId, samuiIds)
          : false;
        audited.push(...auditReceipts(receipts, itemCategoryMap, categoryNames, { isSamui }));
      }
      // Tri global après concat multi-stores (même garde-fou que receipts-audit).
      audited.sort((a, b) => a.time.localeCompare(b.time) || a.receipt_number.localeCompare(b.receipt_number));

      const storedAt = accountRows.reduce<string | null>(
        (acc, r) => (acc === null || r.updated_at > acc ? r.updated_at : acc),
        null,
      );
      shops.push(resumeShop(key, label, audited, storedAt));
    }

    const payload: PriceAuditResponse = { date, shops };
    setCachedPriceAudit(date, payload);
    return NextResponse.json(payload);
  } catch (err) {
    const message = errorMessage(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
