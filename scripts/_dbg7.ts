import { getSupabaseServerClient } from "@/lib/supabase-server";
import { getAccountsAsync } from "@/lib/loyverse/accounts-server";
import { fetchCatalogWithCache } from "@/lib/loyverse/catalog-cache";
import { auditReceipts } from "@/modules/loyverse/lib/receipts-audit";
import { toLoyverseReceipt, type StoredReceiptLine, type StoredReceiptRow } from "@/modules/loyverse/lib/receipts-store";
import type { LoyverseReceipt } from "@/modules/loyverse-sandbox/types";

async function main() {
  const date = "2026-12-08";
  const supabase = getSupabaseServerClient();
  const accounts = await getAccountsAsync();
  const account = accounts.find((a) => a.key === "karon")!;
  const catalog = await fetchCatalogWithCache(account);
  const [headersRes, itemsRes] = await Promise.all([
    supabase.from("loyverse_receipts")
      .select("account_key, store_id, date, receipt_number, type, cancelled_at, receipt_date, employee_id, total, payments, updated_at")
      .eq("date", date).eq("account_key", "karon").limit(10000),
    supabase.from("loyverse_receipt_items")
      .select("account_key, store_id, date, receipt_number, line_index, item_id, item_name, variant_name, quantity, unit_price, total_money")
      .eq("date", date).eq("account_key", "karon").limit(20000),
  ]);
  if (headersRes.error) throw new Error(headersRes.error.message);
  if (itemsRes.error) throw new Error(itemsRes.error.message);
  console.log("headers karon:", headersRes.data?.length, "items karon:", itemsRes.data?.length);
  const linesByReceipt = new Map<string, StoredReceiptLine[]>();
  for (const it of (itemsRes.data ?? []) as unknown as (StoredReceiptLine & { account_key: string; store_id: string; date: string; receipt_number: string })[]) {
    const key = `${it.account_key}|${it.store_id}|${it.date}|${it.receipt_number}`;
    const arr = linesByReceipt.get(key) ?? [];
    arr.push({ item_id: it.item_id ?? null, item_name: it.item_name, variant_name: it.variant_name ?? null, quantity: Number(it.quantity ?? 0), unit_price: Number(it.unit_price ?? 0), total_money: Number(it.total_money ?? 0) });
    linesByReceipt.set(key, arr);
  }
  type Row = StoredReceiptRow & { updated_at: string };
  type HeaderRow = Omit<Row, "line_items" | "time" | "location_id">;
  const rows: Row[] = ((headersRes.data ?? []) as unknown as HeaderRow[]).map((h) => ({
    ...h, total: Number(h.total ?? 0), time: "", location_id: null as string | null,
    line_items: linesByReceipt.get(`${h.account_key}|${h.store_id}|${h.date}|${h.receipt_number}`) ?? [],
  })) as unknown as Row[];
  const target = rows.find((r) => r.receipt_number === "1-4734");
  if (!target) { console.log("1-4734 introuvable"); return; }
  console.log("1-4734 store_id:", target.store_id, "| lines:", target.line_items.length);
  for (const l of target.line_items) console.log("   ", l.item_name, "|", l.variant_name ?? "—", "| ×", l.quantity);
  const receipt: LoyverseReceipt = toLoyverseReceipt(target);
  const [audited] = auditReceipts([receipt], catalog.itemCategoryMap, catalog.categoryNames);
  console.log(`→ D=${audited.drinks} discount=${audited.discount} ok=${audited.option_ok}`);
  for (const l of audited.lines) console.log(`   [${l.bucket}] ${l.item_name} ×${l.quantity}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
