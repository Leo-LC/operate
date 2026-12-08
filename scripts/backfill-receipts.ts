// One-shot / réutilisable : backfill des reçus Loyverse dans
// `loyverse_receipts` (table de l'onglet Price Check) pour les N derniers
// jours — les reçus n'étaient pas stockés avant la migration du 2026-12-08.
// Contrairement à la sync complète, ne touche ni snapshots ni shifts.
//
// Usage: npx tsx --env-file=<path>/.env.local scripts/backfill-receipts.ts [days=30]

import { getSupabaseServerClient } from "@/lib/supabase-server";
import { loyverseFetch, loyverseFetchAll, type Account } from "@/lib/loyverse/client";
import { bangkokDates } from "@/lib/dates";
import { dateRangeForDay } from "@/modules/loyverse-sandbox/lib/aggregate-receipts";
import type { LoyverseReceipt, LoyverseStore } from "@/modules/loyverse-sandbox/types";
import { projectReceipt, upsertReceiptRows } from "@/modules/loyverse/lib/receipts-store";

async function main() {
  const days = Math.min(60, Math.max(1, Number(process.argv[2]) || 30));
  const dates = bangkokDates(days); // du plus ancien au plus récent
  const supabase = getSupabaseServerClient();

  const { data: accounts, error } = await supabase
    .from("loyverse_accounts")
    .select("key, label, token")
    .eq("is_active", true);
  if (error) throw error;

  let totalStored = 0;
  for (const row of accounts ?? []) {
    const account: Account = {
      key: (row.key as string).trim(),
      label: ((row.label ?? row.key) as string).trim(),
      token: (row.token as string).trim(),
    };
    const stores = await loyverseFetch<{ stores: LoyverseStore[] }>(account, "/stores", { limit: 50 });
    for (const store of stores.stores ?? []) {
      let storedForStore = 0;
      for (const date of dates) {
        const range = dateRangeForDay(date);
        const receipts = await loyverseFetchAll<LoyverseReceipt>(account, "/receipts", "receipts", {
          store_id: store.id,
          created_at_min: range.created_at_min,
          created_at_max: range.created_at_max,
        });
        const rows = receipts
          .map((r) => projectReceipt(r, account.key, store.id, date, null))
          .filter((r): r is NonNullable<typeof r> => r !== null);
        await upsertReceiptRows(supabase, rows, null);
        storedForStore += rows.length;
      }
      console.log(`${account.key} / ${store.name}: ${storedForStore} reçus stockés (${days} jours)`);
      totalStored += storedForStore;
    }
  }
  console.log(`\nTotal : ${totalStored} reçus stockés.`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
