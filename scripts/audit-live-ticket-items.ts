// One-shot : liste les articles d'entrée/ticket ACTUELS du catalogue Loyverse
// (API live, pas l'historique), par store, pour vérifier ce qui existe encore.
// Les entrées gratuites ("Kid Free"…) sont marquées "exclu du compteur".
//
// Usage: npx tsx scripts/audit-live-ticket-items.ts

import { getSupabaseServerClient } from "@/lib/supabase-server";
import { loyverseFetchAll, type Account } from "@/lib/loyverse/client";
import { isFreeKidEntry, normalizeItemName } from "@/modules/loyverse-sandbox/mapping-config";

interface LoyverseItem {
  id: string;
  item_name?: string | null;
  category_id?: string | null;
  available?: boolean;
  track_stock?: boolean;
  variants?: Array<{ id: string; variant_name?: string | null }>;
}

async function main() {
  const supabase = getSupabaseServerClient();
  const { data: accounts, error } = await supabase
    .from("loyverse_accounts")
    .select("key, label, token")
    .eq("is_active", true);
  if (error) throw error;

  for (const row of accounts ?? []) {
    const account: Account = {
      key: (row.key as string).trim(),
      label: ((row.label ?? row.key) as string).trim(),
      token: (row.token as string).trim(),
    };
    let items: LoyverseItem[] = [];
    try {
      items = await loyverseFetchAll<LoyverseItem>(account, "/items", "items");
    } catch (e) {
      console.log(`\n── ${account.key}: ERREUR API ${e instanceof Error ? e.message : e}`);
      continue;
    }

    const ticketItems = items.filter((it) => {
      const n = normalizeItemName(it.item_name);
      return n.includes("ticket") || n.includes("entry") || n.includes("admission") || n.includes("adult") || n.includes("kid") || n.includes("child") || n.includes("enfant");
    });

    console.log(`\n── Compte ${account.key} (${account.label}) : ${items.length} articles au total`);
    if (ticketItems.length === 0) {
      console.log("   (aucun article nommé ticket/entry/adult/kid/child)");
      continue;
    }
    for (const it of ticketItems) {
      // items API n'expose pas category_name → indicative
      const flag = isFreeKidEntry(normalizeItemName(it.item_name)) ? "  [exclu du compteur — gratuit]" : "";
      console.log(`   ${it.item_name}  (id=${it.id.slice(0, 8)}…${flag})`);
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
