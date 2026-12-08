import { getSupabaseServerClient } from "@/lib/supabase-server";
import { getAccountsAsync } from "@/lib/loyverse/accounts-server";
import { fetchCatalogWithCache } from "@/lib/loyverse/catalog-cache";
import { auditReceipt } from "@/modules/loyverse/lib/receipts-audit";
import { toLoyverseReceipt, type StoredReceiptRow } from "@/modules/loyverse/lib/receipts-store";
import type { LoyverseReceipt } from "@/modules/loyverse-sandbox/types";

async function main() {
  const supabase = getSupabaseServerClient();
  const accounts = await getAccountsAsync();
  const accountMap = new Map(accounts.map((a) => [a.key, a]));
  const targets: Array<[string, string, string]> = [
    ["karon", "1-4734", "2026-12-08"],
    ["chiangmai", "1-4222", "2026-12-08"],
  ];
  for (const [accountKey, rn, date] of targets) {
    const account = accountMap.get(accountKey)!;
    const catalog = await fetchCatalogWithCache(account);
    const [hRes, iRes] = await Promise.all([
      supabase.from("loyverse_receipts").select("*")
        .eq("account_key", accountKey).eq("date", date).eq("receipt_number", rn).maybeSingle(),
      supabase.from("loyverse_receipt_items").select("*")
        .eq("account_key", accountKey).eq("date", date).eq("receipt_number", rn).order("line_index"),
    ]);
    if (hRes.error || iRes.error) throw new Error("q");
    const head = hRes.data as unknown as Record<string, unknown>;
    const items = iRes.data ?? [];
    for (const i of items) {
      const itemId = i.item_id as string | null;
      const catId = itemId ? catalog.itemCategoryMap.get(itemId) : undefined;
      console.log(`${accountKey} ${rn} L${i.line_index}: ${i.item_name} | item_id=${itemId ? itemId.slice(0, 8) : "NULL"} | inCatalog=${catId !== undefined} | cat=${catId ? catalog.categoryNames.get(catId) ?? catId : "—"}`);
    }
    const row: StoredReceiptRow = {
      ...(head as unknown as StoredReceiptRow),
      line_items: items.map((i) => ({
        item_id: (i.item_id as string) ?? null,
        item_name: i.item_name as string,
        variant_name: (i.variant_name as string) ?? null,
        quantity: Number(i.quantity ?? 0),
        unit_price: Number(i.unit_price ?? 0),
        total_money: Number(i.total_money ?? 0),
      })),
    };
    const receipt: LoyverseReceipt = toLoyverseReceipt(row);
    const audited = auditReceipt(receipt, catalog.itemCategoryMap, catalog.categoryNames);
    console.log(`→ E=${audited.entries} D=${audited.drinks} full=${audited.full} discount=${audited.discount}`);
    for (const l of audited.lines) console.log(`   [${l.bucket}] ${l.item_name} ×${l.quantity}`);
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
