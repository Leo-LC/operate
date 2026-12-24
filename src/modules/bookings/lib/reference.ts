import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Stable human reference in the prototype's format: `BK-1033`.
 * Retries on the unique index; the caller inserts with this value.
 */
export async function generateBookingReference(supabase: SupabaseClient): Promise<string> {
  for (let attempt = 0; attempt < 6; attempt++) {
    const candidate = `BK-${Math.floor(1000 + Math.random() * 9000)}`;
    const { data } = await supabase.from("bookings").select("id").eq("reference", candidate).limit(1);
    if (!data || data.length === 0) return candidate;
  }
  // Practically unreachable; widen the space.
  return `BK-${Math.floor(10000 + Math.random() * 90000)}`;
}
