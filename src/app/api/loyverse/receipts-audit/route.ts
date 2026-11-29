import { NextResponse } from "next/server";
import { getAccountByKeyAsync } from "@/lib/loyverse/accounts-server";
import { fetchCatalogWithCache } from "@/lib/loyverse/catalog-cache";
import { loyverseFetch, loyverseFetchAll } from "@/lib/loyverse/client";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import type { LoyverseReceipt, LoyverseStore } from "@/modules/loyverse-sandbox/types";
import { requireLoyverseOwner } from "@/modules/loyverse/lib/guard";
import { auditReceipts } from "@/modules/loyverse/lib/receipts-audit";
import { getSamuiLocationIds, isSamuiStore } from "@/modules/loyverse/lib/sync";
import { getLocationIdForStoreAsync } from "@/modules/loyverse/lib/store-mapping";
import { dateRangeForDay } from "@/modules/loyverse-sandbox/lib/aggregate-receipts";

// Audit des tickets d'une journée pour un shop (account), owner-only.
// Les reçus sont fetchés live auprès de Loyverse (comme la sync) et
// classifiés avec les mêmes buckets — rien n'est persisté.

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(request: Request) {
  const guard = await requireLoyverseOwner();
  if (!guard.ok) return guard.response;

  const url = new URL(request.url);
  const date = url.searchParams.get("date") ?? "";
  const accountKey = url.searchParams.get("account_key") ?? "";
  if (!DATE_RE.test(date)) {
    return NextResponse.json({ error: "Invalid date" }, { status: 400 });
  }

  const account = await getAccountByKeyAsync(accountKey);
  if (!account) {
    return NextResponse.json({ error: "Unknown account" }, { status: 404 });
  }

  try {
    const [storesData, catalog] = await Promise.all([
      loyverseFetch<{ stores: LoyverseStore[] }>(account, "/stores", { limit: 50 }),
      fetchCatalogWithCache(account),
    ]);
    const stores = storesData.stores ?? [];
    const samuiIds = await getSamuiLocationIds(getSupabaseServerClient());
    const range = dateRangeForDay(date);

    const audited = [];
    for (const store of stores) {
      const receipts = await loyverseFetchAll<LoyverseReceipt>(account, "/receipts", "receipts", {
        store_id: store.id,
        created_at_min: range.created_at_min,
        created_at_max: range.created_at_max,
      });
      const locationId = await getLocationIdForStoreAsync(store.id, account.key);
      const isSamui = isSamuiStore(store, account, locationId, samuiIds);
      const dayReceipts = receipts.filter((r) => {
        const local = (r.receipt_date ?? r.created_at ?? "").slice(0, 10);
        return local === date && r.store_id === store.id;
      });
      audited.push(...auditReceipts(dayReceipts, catalog.itemCategoryMap, catalog.categoryNames, { isSamui }));
    }
    // Tri global après concat multi-stores (ancien + nouveau POS).
    audited.sort((a, b) => a.time.localeCompare(b.time) || a.receipt_number.localeCompare(b.receipt_number));

    return NextResponse.json({ date, account_key: accountKey, receipts: audited });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
