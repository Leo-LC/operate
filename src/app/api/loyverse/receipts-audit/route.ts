import { NextResponse } from "next/server";
import { getAccountByKeyAsync } from "@/lib/loyverse/accounts-server";
import { fetchCatalogWithCache } from "@/lib/loyverse/catalog-cache";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import { requireLoyverseOwner } from "@/modules/loyverse/lib/guard";
import { auditReceipt } from "@/modules/loyverse/lib/receipts-audit";
import { getSamuiLocationIds } from "@/modules/loyverse/lib/sync";
import { readStoredReceipts, toLoyverseReceipt } from "@/modules/loyverse/lib/receipts-store";

// Audit des tickets d'une journée pour un shop (account), owner-only.
// Les reçus viennent de la base (loyverse_receipts + loyverse_receipt_items,
// écrits par la sync) — plus aucun fetch Loyverse ici : une seule source.
// La classification utilise les mêmes buckets que la sync (catalogue en cache).

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(request: Request) {
  const guard = await requireLoyverseOwner();
  if (!guard.ok) return guard.response;

  const url = new URL(request.url);
  const date = url.searchParams.get("date") ?? "";
  const accountKey = url.searchParams.get("account_key") ?? "";
  if (!DATE_RE.test(date)) {
    return NextResponse.json({ error: "Invalid date" }, { status: 400 });
  }

  const account = await getAccountByKeyAsync(accountKey);
  if (!account) {
    return NextResponse.json({ error: "Unknown account" }, { status: 404 });
  }

  try {
    const supabase = getSupabaseServerClient();
    const [rows, catalog, samuiIds] = await Promise.all([
      readStoredReceipts(supabase, { accountKey, dates: [date] }),
      fetchCatalogWithCache(account),
      getSamuiLocationIds(supabase),
    ]);
    const { itemCategoryMap, categoryNames } = catalog;

    const audited = rows
      .map((row) => {
        // Samui : location mappée dans les ids Samui, sinon fallback sur la clé
        // du compte (l'ancien POS garde son historique sous son propre store).
        const isSamui =
          (row.location_id !== null && samuiIds.has(row.location_id)) ||
          accountKey.toLowerCase().includes("samui");
        return auditReceipt(toLoyverseReceipt(row), itemCategoryMap, categoryNames, { isSamui });
      })
      .sort((a, b) => a.time.localeCompare(b.time) || a.receipt_number.localeCompare(b.receipt_number));

    return NextResponse.json({ date, account_key: accountKey, receipts: audited });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
