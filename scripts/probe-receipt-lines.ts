// Probe : compare le nombre de lignes stockées (loyverse_receipt_items) et le
// nombre de line_items renvoyés par l'API Loyverse, pour les reçus d'un shop
// à une date. Détecte une perte de lignes dans la chaîne fetch → stockage.
//
// Usage: npx tsx --env-file=<path>/.env.local scripts/probe-receipt-lines.ts <account_key> <YYYY-MM-DD>

import { getSupabaseServerClient } from "@/lib/supabase-server";
import { getAccountsAsync } from "@/lib/loyverse/accounts-server";
import { loyverseFetch, loyverseFetchAll } from "@/lib/loyverse/client";
import { dateRangeForDay } from "@/modules/loyverse-sandbox/lib/aggregate-receipts";
import type { LoyverseReceipt, LoyverseStore } from "@/modules/loyverse-sandbox/types";

async function main() {
  const accountKey = process.argv[2] ?? "karon";
  const date = process.argv[3] ?? new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Bangkok" });
  const supabase = getSupabaseServerClient();
  const accounts = await getAccountsAsync();
  const account = accounts.find((a) => a.key === accountKey);
  if (!account) throw new Error(`compte inconnu: ${accountKey}`);

  // Stocké : lignes par reçu
  const stored = new Map<string, number>();
  const { data: itemRows, error } = await supabase
    .from("loyverse_receipt_items")
    .select("receipt_number, line_index")
    .eq("account_key", account.key)
    .eq("date", date)
    .limit(20000);
  if (error) throw new Error(error.message);
  for (const r of itemRows ?? []) {
    stored.set(r.receipt_number as string, (stored.get(r.receipt_number as string) ?? 0) + 1);
  }

  // API : line_items par reçu
  const range = dateRangeForDay(date);
  const stores = await loyverseFetch<{ stores: LoyverseStore[] }>(account, "/stores", { limit: 50 });
  for (const store of stores.stores ?? []) {
    const receipts = await loyverseFetchAll<LoyverseReceipt>(account, "/receipts", "receipts", {
      store_id: store.id,
      created_at_min: range.created_at_min,
      created_at_max: range.created_at_max,
    });
    let mismatches = 0;
    let checked = 0;
    for (const r of receipts) {
      if (!r.receipt_number) continue;
      const apiLines = r.line_items?.length ?? 0;
      const dbLines = stored.get(r.receipt_number) ?? 0;
      if (apiLines === 0) continue; // reçu sans ligne (remboursement vide ?)
      checked++;
      if (apiLines !== dbLines) {
        mismatches++;
        if (mismatches <= 5) {
          console.log(`✗ ${store.name} ${r.receipt_number}: API=${apiLines} lignes, DB=${dbLines}`);
          for (const l of r.line_items ?? []) {
            console.log(`    API: ${l.item_name} | variant=${l.variant_name ?? "—"} | qty=${l.quantity}`);
          }
        }
      }
    }
    console.log(`${store.name}: ${checked} reçus comparés, ${mismatches} écart(s) de lignes`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
