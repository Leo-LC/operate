// Probe : comment chaque article d'un shop est résolu (catégorie POS → bucket),
// pour diagnostiquer un tracking boissons manquant (ex. "Take away drinks").
//
// Usage: npx tsx --env-file=<path>/.env.local scripts/probe-buckets.ts <account_key>

import { getAccountsAsync } from "@/lib/loyverse/accounts-server";
import { fetchCatalogWithCache } from "@/lib/loyverse/catalog-cache";
import { resolveSalesBucket } from "@/modules/loyverse-sandbox/lib/../mapping-config";

async function main() {
  const accountKey = process.argv[2] ?? "karon";
  const accounts = await getAccountsAsync();
  const account = accounts.find((a) => a.key === accountKey);
  if (!account) throw new Error(`compte inconnu: ${accountKey}`);
  const catalog = await fetchCatalogWithCache(account);

  // Groupe par catégorie POS, montre le bucket résolu de chaque item.
  const itemNames = new Map<string, string>();
  for (const item of catalog.items) itemNames.set(item.id, item.item_name ?? item.id);
  const byCategory = new Map<string, Array<{ name: string; bucket: string; id: string | null }>>();
  for (const [itemId, categoryId] of Array.from(catalog.itemCategoryMap.entries())) {
    const categoryName = categoryId ? catalog.categoryNames.get(categoryId) ?? "(inconnue)" : "(sans catégorie)";
    const itemName = itemNames.get(itemId) ?? itemId;
    const bucket = resolveSalesBucket(categoryId, categoryName, itemName);
    const arr = byCategory.get(categoryName) ?? [];
    arr.push({ name: itemName, bucket, id: itemId });
    byCategory.set(categoryName, arr);
  }
  for (const [cat, items] of Array.from(byCategory.entries()).sort()) {
    const drinksCount = items.filter((i) => i.bucket === "drinks").length;
    console.log(`\n== ${cat} (${items.length} items, ${drinksCount} drinks) ==`);
    for (const i of items.slice(0, 8)) console.log(`   ${i.bucket.padEnd(9)} ${i.name}`);
    if (items.length > 8) console.log(`   … +${items.length - 8}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
