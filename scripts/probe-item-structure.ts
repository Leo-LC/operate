import { getSupabaseServerClient } from "@/lib/supabase-server";
import { loyverseFetchAll, type Account } from "@/lib/loyverse/client";
async function main() {
  const supabase = getSupabaseServerClient();
  const { data } = await supabase.from("loyverse_accounts").select("key, label, token").eq("is_active", true);
  for (const row of data ?? []) {
    const account: Account = { key: row.key, label: row.label ?? row.key, token: row.token };
    const items = await loyverseFetchAll<any>(account, "/items", "items");
    const t = items.filter((i) => /^(adult|kid|a\.adult|a\.kid|adult capybara|kid capybara|adult all access|kid all access)$/i.test((i.item_name ?? "").trim()));
    console.log(`\n== ${account.key}`);
    for (const it of t.slice(0, 2)) console.log(JSON.stringify(it, null, 1));
  }
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
