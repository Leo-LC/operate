// One-shot : liste les articles réellement comptés comme "visiteurs"
// (bucket ticket) en passant chaque item de loyverse_daily_sales dans le
// resolver de production (resolveSalesBucket / resolveSalesBucketForSamui).
// Affiche aussi les items proches NON comptés (bucket other) pour vérification.
//
// Usage: npx tsx scripts/list-ticket-items.ts [YYYY-MM (défaut: tout l'historique)]

import { getSupabaseServerClient } from "@/lib/supabase-server";
import { DEFAULT_ORG_ID } from "@/lib/constants";
import { isFreeKidEntry, resolveSalesBucket, resolveSalesBucketForSamui } from "@/modules/loyverse-sandbox/mapping-config";

interface SalesItem {
  item_id?: string | null;
  item_name?: string | null;
  category_id?: string | null;
  category_name?: string | null;
  quantity?: number | null;
}

async function main() {
  const monthArg = process.argv[2];
  const supabase = getSupabaseServerClient();

  let query = supabase.from("loyverse_daily_sales").select("location_id, store_id, date, sales_by_item");
  if (monthArg && /^\d{4}-\d{2}$/.test(monthArg)) {
    const [y, m] = monthArg.split("-").map(Number);
    const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
    query = query.gte("date", `${monthArg}-01`).lt("date", `${next}-01`);
  }
  const [salesRes, locRes] = await Promise.all([
    query,
    supabase.from("locations").select("id, name, slug").eq("organization_id", DEFAULT_ORG_ID),
  ]);
  if (salesRes.error) throw salesRes.error;

  const samuiIds = new Set<string>();
  const idToName = new Map<string, string>();
  for (const loc of locRes.data ?? []) {
    idToName.set((loc as { id: string }).id, (loc as { name: string }).name);
    if (`${(loc as { name: string }).name} ${(loc as { slug?: string | null }).slug ?? ""}`.toLowerCase().includes("samui")) {
      samuiIds.add((loc as { id: string }).id);
    }
  }

  type ItemInfo = { name: string; category: string; qty: number; stores: Set<string> };
  const ticket = new Map<string, ItemInfo>();
  const otherTicketish = new Map<string, ItemInfo>(); // contient ticket/entry/adult mais bucket ≠ ticket

  for (const row of salesRes.data ?? []) {
    const items = Array.isArray(row.sales_by_item) ? (row.sales_by_item as SalesItem[]) : [];
    if (items.length === 0) continue;
    const isSamui = row.location_id ? samuiIds.has(row.location_id as string) : false;
    const storeName = (row.location_id ? idToName.get(row.location_id as string) : null) ?? `store:${row.store_id}`;
    for (const it of items) {
      const qty = Number(it.quantity ?? 0);
      if (!qty) continue;
      const name = (it.item_name ?? "").trim() || "(sans nom)";
      const cat = (it.category_name ?? "(sans catégorie)").trim();
      const bucket = isSamui
        ? resolveSalesBucketForSamui(it.category_id, it.category_name, it.item_name)
        : resolveSalesBucket(it.category_id, it.category_name, it.item_name);
      const n = name.toLowerCase();
      // "Kid Free" et variantes : exclus du compteur visiteurs depuis déc. 2026.
      if (isFreeKidEntry(n)) {
        const e = otherTicketish.get(n) ?? { name, category: cat, qty: 0, stores: new Set<string>() };
        e.qty += qty;
        e.stores.add(storeName);
        otherTicketish.set(n, e);
      } else if (bucket === "ticket") {
        const e = ticket.get(n) ?? { name, category: cat, qty: 0, stores: new Set<string>() };
        e.qty += qty;
        e.stores.add(storeName);
        ticket.set(n, e);
      } else if (/ticket|entry|admission|adult|kid|child|enfant/.test(n)) {
        const e = otherTicketish.get(n) ?? { name, category: cat, qty: 0, stores: new Set<string>() };
        e.qty += qty;
        e.stores.add(storeName);
        otherTicketish.set(n, e);
      }
    }
  }

  const fmtQty = (v: number) => v.toLocaleString("en-GB", { maximumFractionDigits: 0 });
  const sorted = (m: Map<string, ItemInfo>) => Array.from(m.values()).sort((a, b) => a.name.localeCompare(b.name));

  console.log(`\n=== Articles comptés comme VISITEURS (bucket ticket) — ${monthArg ?? "tout l'historique"} ===`);
  for (const e of sorted(ticket)) {
    console.log(`${e.name.padEnd(28)} [cat: ${e.category}]  qty=${fmtQty(e.qty)}  (${Array.from(e.stores).sort().join(", ")})`);
  }
  console.log(`\nTotal articles comptés: ${ticket.size}`);

  console.log(`\n=== Items proches NON comptés (contient ticket/entry/adult/kid mais bucket ≠ ticket) ===`);
  for (const e of sorted(otherTicketish)) {
    console.log(`${e.name.padEnd(28)} [cat: ${e.category}]  qty=${fmtQty(e.qty)}  (${Array.from(e.stores).sort().join(", ")})`);
  }
  if (otherTicketish.size === 0) console.log("(aucun)");
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
