// One-shot : dump les line_items BRUTS des reçus du jour (API live Loyverse)
// pour repérer le champ qui porte les options "FULL PRICE (no drink)" /
// "DISCOUNT (buy drink)" sur les articles Adult/Kid (+ Laguna Capybara/All Access).
//
// Usage: npx tsx --env-file=<path>/.env.local scripts/probe-ticket-options.ts [date]

import { getSupabaseServerClient } from "@/lib/supabase-server";
import { loyverseFetchAll, type Account } from "@/lib/loyverse/client";
import { dateRangeForDay } from "@/modules/loyverse-sandbox/lib/aggregate-receipts";
import type { LoyverseReceipt } from "@/modules/loyverse-sandbox/types";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const date = process.argv[2] ?? new Date().toISOString().slice(0, 10);
if (!DATE_RE.test(date)) {
  console.error("Date invalide:", date);
  process.exit(1);
}

const TICKETISH = /adult|kid|child|enfant|capybara|all\s*access|ticket|entry/i;

async function main() {
  const supabase = getSupabaseServerClient();
  const { data: accounts, error } = await supabase
    .from("loyverse_accounts")
    .select("key, label, token")
    .eq("is_active", true);
  if (error) throw error;

  const range = dateRangeForDay(date);

  for (const row of accounts ?? []) {
    const account: Account = {
      key: (row.key as string).trim(),
      label: ((row.label ?? row.key) as string).trim(),
      token: (row.token as string).trim(),
    };
    console.log(`\n═══ Compte ${account.key} (${account.label}) — ${date} ═══`);
    const storesRes = await loyverseFetchAll<{ id: string; name: string }>(account, "/stores", "stores", { limit: 50 });
    for (const store of storesRes) {
      const receipts = await loyverseFetchAll<LoyverseReceipt>(account, "/receipts", "receipts", {
        store_id: store.id,
        created_at_min: range.created_at_min,
        created_at_max: range.created_at_max,
      });
      const day = receipts.filter((r) => (r.receipt_date ?? r.created_at ?? "").slice(0, 10) === date);
      console.log(`\n── Store ${store.name} (${store.id.slice(0, 8)}…) : ${day.length} reçus`);

      // 1) Toutes les clés vues sur les line_items (pour découvrir les champs dispo)
      const allKeys = new Set<string>();
      const receiptKeys = new Set<string>();
      for (const r of day) {
        for (const k of Object.keys(r)) receiptKeys.add(k);
        for (const l of r.line_items ?? []) for (const k of Object.keys(l)) allKeys.add(k);
      }
      console.log(`   clés reçu:    ${Array.from(receiptKeys).join(", ")}`);
      console.log(`   clés ligne:   ${Array.from(allKeys).join(", ")}`);

      // 2) Dump brut des lignes type ticket (Adult/Kid/Capybara/All Access…)
      let dumped = 0;
      for (const r of day) {
        for (const l of r.line_items ?? []) {
          if (!TICKETISH.test(l.item_name ?? "")) continue;
          console.log(`   [${r.receipt_number} ${r.receipt_type}] ${JSON.stringify(l)}`);
          dumped++;
          if (dumped >= 25) break;
        }
        if (dumped >= 25) break;
      }
      if (dumped === 0) console.log("   (aucune ligne type ticket trouvée)");

      // 3) Aperçu: 2 reçus complets bruts
      for (const r of day.slice(0, 2)) {
        console.log(`   ── reçu complet ${r.receipt_number}:`);
        console.log(`      ${JSON.stringify(r)}`);
      }
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
