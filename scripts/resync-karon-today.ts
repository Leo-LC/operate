// One-shot : re-synchronise UNIQUEMENT le store Karon pour la date Bangkok du
// jour, en réutilisant le vrai code d'agrégation (aggregateReceipts, avec
// l'override lineBucketOverride actif) et en répliquant l'upsert snapshot de
// sync.ts (upsertSnapshot). Ne touche ni aux shifts, ni à loyverse_daily_sales
// (sales_by_item reflète le brut Loyverse, volontairement non reclassé).
//
// Usage: npx tsx --env-file=.env.local scripts/resync-karon-today.ts
//
// Le store et la date sont paramétrables: scripts/resync-karon-today.ts [store_id] [date]

import { aggregateReceipts, dateRangeForDay } from "@/modules/loyverse-sandbox/lib/aggregate-receipts";
import { fetchCatalogWithCache } from "@/lib/loyverse/catalog-cache";
import { getLocationIdForStoreAsync } from "@/modules/loyverse/lib/store-mapping";
import { loyverseFetchAll } from "@/lib/loyverse/client";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import type { LoyverseReceipt } from "@/modules/loyverse-sandbox/types";
import { bangkokDates as getBangkokDates } from "@/lib/dates";

const STORE_ID = process.argv[2] ?? "eadac5fb-8772-4644-83cb-53fe0afbc000"; // Karon
const ACCOUNT_KEY = process.argv[3] ?? "karon";
const DATE = process.argv[4] ?? getBangkokDates(1)[0];

if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
  console.error("SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY manquants");
  process.exit(1);
}

async function main() {
  const supabase = getSupabaseServerClient();

  const { data: accRow, error } = await supabase
    .from("loyverse_accounts")
    .select("key, label, token")
    .eq("key", ACCOUNT_KEY)
    .eq("is_active", true)
    .single();
  if (error || !accRow?.token) throw new Error(`Compte ${ACCOUNT_KEY} introuvable/inactif: ${error?.message}`);
  const account = { key: accRow.key.trim(), label: (accRow.label ?? accRow.key).trim(), token: accRow.token.trim() };

  const before = await supabase
    .from("loyverse_daily_snapshots")
    .select("tickets_sold, drinks_sold, snacks_sold, sales_drinks_ttc, sales_merchandise_ttc, sales_ticket_ttc, sales_snack_ttc, sales_card_surcharge, revenue_total, receipt_count, sale_count")
    .eq("account_key", account.key).eq("store_id", STORE_ID).eq("date", DATE).maybeSingle();
  console.log(`AVANT  (${account.key} ${STORE_ID} ${DATE}):`, JSON.stringify(before.data));

  const location_id = await getLocationIdForStoreAsync(STORE_ID, account.key);
  const catalog = await fetchCatalogWithCache(account);
  const range = dateRangeForDay(DATE);
  const receipts = await loyverseFetchAll<LoyverseReceipt>(account, "/receipts", "receipts", {
    store_id: STORE_ID,
    created_at_min: range.created_at_min,
    created_at_max: range.created_at_max,
  });
  console.log(`Reçus fetchés: ${receipts.length}`);

  const { proposed, challenges, meta } = aggregateReceipts(
    receipts, DATE, STORE_ID, catalog.itemCategoryMap, catalog.categoryNames, { isSamui: false },
  );

  const revenue_total =
    proposed.sales_drinks_ttc + proposed.sales_ticket_ttc + proposed.sales_snack_ttc +
    proposed.sales_merchandise_ttc + proposed.sales_card_surcharge;
  const ticketsSold = challenges.tickets_sold;

  const row = {
    account_key: account.key,
    store_id: STORE_ID,
    location_id,
    date: DATE,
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
    avg_ticket: ticketsSold > 0 ? revenue_total / ticketsSold : 0,
    unmapped_line_items: meta.unmapped_line_items,
    unmapped_payments: meta.unmapped_payments,
    updated_at: new Date().toISOString(),
  };

  const { error: upErr } = await supabase
    .from("loyverse_daily_snapshots")
    .upsert(row, { onConflict: "account_key,store_id,date" });
  if (upErr) throw upErr;

  const after = await supabase
    .from("loyverse_daily_snapshots")
    .select("tickets_sold, drinks_sold, snacks_sold, sales_drinks_ttc, sales_merchandise_ttc, sales_ticket_ttc, sales_snack_ttc, sales_card_surcharge, revenue_total, receipt_count, sale_count")
    .eq("account_key", account.key).eq("store_id", STORE_ID).eq("date", DATE).maybeSingle();
  console.log(`APRÈS  (${account.key} ${STORE_ID} ${DATE}):`, JSON.stringify(after.data));
  console.log(`Meta: receipts=${meta.receipt_count} sales=${meta.sale_count} cancelled=${meta.cancelled_count} unmapped_lines=${meta.unmapped_line_items}`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
