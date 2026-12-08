// One-shot : vérifie le bucket résolu + les variantes (options FULL PRICE /
// DISCOUNT) des articles ticket (Adult/Kid/Capybara/All Access…) par compte,
// avec le catalogue réel (catégories Loyverse).
//
// Usage: npx tsx --env-file=<path>/.env.local scripts/verify-ticket-mapping.ts

import { getSupabaseServerClient } from "@/lib/supabase-server";
import { loyverseFetchAll, type Account } from "@/lib/loyverse/client";
import {
  normalizeItemName,
  resolveSalesBucket,
  isFreeKidEntry,
  isAdultEntryItem,
} from "@/modules/loyverse-sandbox/mapping-config";

interface RawItem {
  id: string;
  item_name?: string | null;
  category_id?: string | null;
  available?: boolean;
  variants?: Array<{ id: string; variant_name?: string | null; prices?: Array<{ price?: number }> }>;
}
interface RawCategory {
  id: string;
  name: string;
}

const TICKETISH = /adult|kid|child|enfant|capybara|all\s*access|ticket|entry|admission/i;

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
    console.log(`\n═══ ${account.key} (${account.label}) ═══`);
    let items: RawItem[] = [];
    let categories: RawCategory[] = [];
    try {
      [items, categories] = await Promise.all([
        loyverseFetchAll<RawItem>(account, "/items", "items"),
        loyverseFetchAll<RawCategory>(account, "/categories", "categories"),
      ]);
    } catch (e) {
      console.log(`  ERREUR API: ${e instanceof Error ? e.message : e}`);
      continue;
    }
    const catNames = new Map(categories.map((c) => [c.id, c.name]));
    const catBuckets = new Map(categories.map((c) => [c.id, resolveSalesBucket(c.id, c.name, null)]));

    const matching = items.filter((it) => TICKETISH.test(normalizeItemName(it.item_name)));
    if (matching.length === 0) {
      console.log("  (aucun article ticket-ish)");
      continue;
    }
    for (const it of matching) {
      const catName = it.category_id ? catNames.get(it.category_id) ?? null : null;
      const bucket = resolveSalesBucket(it.category_id, catName, it.item_name);
      const flag = bucket !== "ticket" ? "  ⚠️ BUCKET≠ticket" : "";
      const free = isFreeKidEntry(it.item_name) ? "  [exclu: kid free]" : "";
      const adult = isAdultEntryItem(it.item_name, it.category_id, catName) ? "  [adult]" : "";
      console.log(`  "${it.item_name}"  cat="${catName ?? "—"}" (cat→${it.category_id ? catBuckets.get(it.category_id) : "?"})  bucket=${bucket}${flag}${free}${adult}`);
      for (const v of it.variants ?? []) {
        const price = v.prices?.[0]?.price;
        console.log(`      variant: "${v.variant_name}"${price != null ? ` @ ${price}` : ""}`);
      }
      if (!it.variants?.length) console.log(`      (sans variante)`);
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
