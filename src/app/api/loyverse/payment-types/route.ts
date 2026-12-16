import { NextResponse } from "next/server";
import { getAccountsAsync } from "@/lib/loyverse/accounts-server";
import { loyverseFetchAll } from "@/lib/loyverse/client";
import { withServerCache } from "@/lib/server-cache";
import { requireLoyverseAccess } from "@/modules/loyverse/lib/guard";

type PaymentTypeRaw = { id: string; name?: string; type?: string };

/**
 * Types de paiement Loyverse (API live, pas la base). C'est le seul appel
 * Loyverse par affichage de l'export : il passe par le cache serveur, les
 * types de paiement ne changent quasiment jamais.
 */
const PAYMENT_TYPES_CACHE_TTL_MS = 5 * 60_000;

export async function GET() {
  const guard = await requireLoyverseAccess();
  if (!guard.ok) return guard.response;

  const paymentTypes = await withServerCache("loyverse:payment-types", PAYMENT_TYPES_CACHE_TTL_MS, async () => {
    const accounts = await getAccountsAsync();
    if (accounts.length === 0) return [];
    // Use first account's payment types - ids are global enough, merge across accounts
    const map = new Map<string, PaymentTypeRaw>();
    for (const account of accounts) {
      try {
        const items = await loyverseFetchAll<PaymentTypeRaw>(account, "/payment_types", "payment_types", {});
        for (const pt of items) map.set(pt.id, pt);
      } catch {
        // ignore per account
      }
    }
    return Array.from(map.values());
  });
  return NextResponse.json({ payment_types: paymentTypes });
}
