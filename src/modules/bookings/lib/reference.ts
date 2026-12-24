import type { SupabaseClient } from "@supabase/supabase-js";

const REF_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

/**
 * Stable human reference: `<SHOP>-<YYMMDD>-<4 chars>` (e.g. CM-241224-K3F9).
 * Retries on the unique index; the caller inserts with this value.
 */
export async function generateBookingReference(
  supabase: SupabaseClient,
  shopCode: string | null,
  bangkokDate: string,
): Promise<string> {
  const shop = (shopCode ?? "bk").replace(/-/g, "").slice(0, 3).toUpperCase();
  const day = bangkokDate.replaceAll("-", "").slice(2); // YYMMDD
  for (let attempt = 0; attempt < 5; attempt++) {
    let suffix = "";
    for (let i = 0; i < 4; i++) {
      suffix += REF_ALPHABET[Math.floor(Math.random() * REF_ALPHABET.length)];
    }
    const candidate = `${shop}-${day}-${suffix}`;
    const { data } = await supabase
      .from("bookings")
      .select("id")
      .eq("reference", candidate)
      .limit(1);
    if (!data || data.length === 0) return candidate;
  }
  // Practically unreachable; fall back to a longer suffix.
  return `${shop}-${day}-${Date.now().toString(36).toUpperCase().slice(-6)}`;
}
