// Test live du pipeline "Price Check" : lit les reçus stockés pour une date,
// rejoue l'audit (receipts-audit) + l'agrégation (price-audit) comme le fait
// GET /api/loyverse/price-audit, sans passer par l'auth HTTP.
//
// Usage: npx tsx --env-file=<path>/.env.local scripts/check-price-audit.ts [YYYY-MM-DD]

import { getSupabaseServerClient } from "@/lib/supabase-server";
import { getAccountsAsync } from "@/lib/loyverse/accounts-server";
import { fetchCatalogWithCache } from "@/lib/loyverse/catalog-cache";
import { auditReceipts } from "@/modules/loyverse/lib/receipts-audit";
import { resumeShop } from "@/modules/loyverse/lib/price-audit";
import { toLoyverseReceipt, type StoredReceiptLine, type StoredReceiptRow } from "@/modules/loyverse/lib/receipts-store";
import { fetchAllPages } from "@/lib/supabase-pages";
import type { LoyverseReceipt } from "@/modules/loyverse-sandbox/types";

const date = process.argv[2] ?? new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Bangkok" });

async function main() {
  const supabase = getSupabaseServerClient();
  const accounts = await getAccountsAsync();
  const accountMap = new Map(accounts.map((a) => [a.key, a]));

  // PostgREST plafonne à ~1000 lignes/requête : pagination obligatoire, sinon
  // les lignes d'index élevé des reçus sont tronquées (faux non-conformes).
  const [headers, items] = await Promise.all([
    fetchAllPages((from, to) =>
      supabase
        .from("loyverse_receipts")
        .select("account_key, store_id, date, receipt_number, type, cancelled_at, receipt_date, employee_id, total, payments, updated_at")
        .eq("date", date)
        .order("receipt_date", { ascending: true })
        .range(from, to),
    ),
    fetchAllPages((from, to) =>
      supabase
        .from("loyverse_receipt_items")
        .select("account_key, store_id, date, receipt_number, line_index, item_id, item_name, variant_name, quantity, unit_price, total_money")
        .eq("date", date)
        .order("line_index", { ascending: true })
        .range(from, to),
    ),
  ]);

  const linesByReceipt = new Map<string, StoredReceiptLine[]>();
  for (const it of items as unknown as (StoredReceiptLine & { account_key: string; store_id: string; date: string; receipt_number: string })[]) {
    const key = `${it.account_key}|${it.store_id}|${it.date}|${it.receipt_number}`;
    const arr = linesByReceipt.get(key) ?? [];
    arr.push({
      item_id: it.item_id ?? null,
      item_name: it.item_name,
      variant_name: it.variant_name ?? null,
      quantity: Number(it.quantity ?? 0),
      unit_price: Number(it.unit_price ?? 0),
      total_money: Number(it.total_money ?? 0),
    });
    linesByReceipt.set(key, arr);
  }

  type Row = StoredReceiptRow & { updated_at: string };
  type HeaderRow = Omit<Row, "line_items" | "time" | "location_id">;
  const rows: Row[] = (headers as unknown as HeaderRow[]).map((h) => ({
    ...h,
    total: Number(h.total ?? 0),
    time: "",
    location_id: null as string | null,
    line_items: linesByReceipt.get(`${h.account_key}|${h.store_id}|${h.date}|${h.receipt_number}`) ?? [],
  })) as unknown as Row[];

  const rowsByAccount = new Map<string, Row[]>();
  for (const row of rows) {
    const arr = rowsByAccount.get(row.account_key);
    if (arr) arr.push(row);
    else rowsByAccount.set(row.account_key, [row]);
  }

  for (const key of Array.from(new Set([...accounts.map((a) => a.key), ...Array.from(rowsByAccount.keys())])).sort()) {
    const account = accountMap.get(key) ?? null;
    const accountRows = rowsByAccount.get(key) ?? [];
    let itemCategoryMap = new Map<string, string | null>();
    let categoryNames = new Map<string, string>();
    if (account) {
      try {
        const catalog = await fetchCatalogWithCache(account);
        itemCategoryMap = catalog.itemCategoryMap;
        categoryNames = catalog.categoryNames;
      } catch {
        // catalogue indisponible
      }
    }

    const rowsByStore = new Map<string, Row[]>();
    for (const row of accountRows) {
      const arr = rowsByStore.get(row.store_id);
      if (arr) arr.push(row);
      else rowsByStore.set(row.store_id, [row]);
    }

    const audited: ReturnType<typeof auditReceipts> = [];
    for (const storeRows of Array.from(rowsByStore.values())) {
      const receipts: LoyverseReceipt[] = storeRows.map(toLoyverseReceipt);
      audited.push(...auditReceipts(receipts, itemCategoryMap, categoryNames));
    }
    const storedAt = accountRows.reduce<string | null>(
      (acc, r) => (acc === null || r.updated_at > acc ? r.updated_at : acc),
      null,
    );
    const s = resumeShop(key, account?.label ?? key, audited, storedAt);
    console.log(
      `${s.label}: reçus=${s.receipt_count} contrôlés=${s.checked} nonConformes=${s.flagged} ` +
        `entrées=${s.entries} boissons=${s.drinks} full=${s.full} discount=${s.discount} inconnu=${s.unknown}`,
    );
    const flagged = audited.filter((a) => !a.option_ok);
    for (const f of flagged.slice(0, 3)) {
      console.log(`   ✗ ${f.receipt_number} ${f.time} — entrées=${f.entries} boissons=${f.drinks} full=${f.full} discount=${f.discount} unknown=${f.unknown_option}`);
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
