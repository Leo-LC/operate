import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Bump a card's `updated_at` after a content change (todos, notes, files).
 * The board surfaces "last touched" from this, so keeping it honest matters;
 * failures are best-effort and never block the primary mutation.
 */
export async function touchCard(
  supabase: SupabaseClient,
  cardId: string,
): Promise<void> {
  await supabase
    .from("project_cards")
    .update({ updated_at: new Date().toISOString() })
    .eq("id", cardId);
}
