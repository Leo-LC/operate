import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import type { ReviewWithLocation, StarRating } from "@/types/review";

const STAR_BY_NUM: Record<number, StarRating> = {
  1: "ONE",
  2: "TWO",
  3: "THREE",
  4: "FOUR",
  5: "FIVE",
};

/** Hard cap so a stale, never-pruned cache can't blow the payload. */
const MAX_ROWS = 500;

/**
 * Durable fallback for the Reviews inbox: returns the unreplied reviews
 * archived in `reviews_cache` (written by the daily sync AND by every inbox
 * fetch — see archive.ts) mapped to the same shape the sync route returns.
 *
 * The inbox keeps a 30-minute localStorage cache; after that it hydrates from
 * here instead of showing "No reviews loaded" and forcing a re-fetch. The
 * selection is optional — `locations` (comma-separated GBP paths) narrows the
 * result, like the sync route.
 */
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabase = getSupabaseServerClient();

  // Column guards (dual-write style, same as archive.ts): comment +
  // media_count come from migration 20261125000000.
  const archiveColsOk = await supabase
    .from("reviews_cache")
    .select("comment, media_count")
    .limit(0)
    .then(({ error }) => !error);

  const url = new URL(request.url);
  const raw = url.searchParams.get("locations");
  const selectedIds =
    raw && raw.length > 0
      ? raw
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : null;

  let query = supabase
    .from("reviews_cache")
    .select("*")
    .eq("has_reply", false)
    .order("create_time", { ascending: false })
    .limit(MAX_ROWS);
  if (selectedIds && selectedIds.length > 0) {
    query = query.in("location_id", selectedIds);
  }
  const { data, error } = await query;
  if (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }

  const reviews: ReviewWithLocation[] = [];
  for (const row of ((data ?? []) as unknown) as Array<Record<string, unknown>>) {
    const starRating = STAR_BY_NUM[row.star_rating as number];
    const id = row.id as string;
    const createTime = row.create_time as string;
    const updateTime = row.update_time as string;
    if (!starRating || !id || !createTime || !updateTime) continue;
    reviews.push({
      reviewId: id.split("/").pop() ?? id,
      name: id,
      starRating,
      comment: archiveColsOk ? ((row.comment as string) ?? "") : "",
      createTime,
      updateTime,
      reviewer: { displayName: (row.reviewer_display_name as string) ?? "Anonymous" },
      reviewMediaItems:
        archiveColsOk && Number(row.media_count ?? 0) > 0
          ? Array.from({ length: Number(row.media_count) }, () => ({ type: "PHOTO" }))
          : undefined,
      locationName: (row.location_id as string) ?? "",
      locationTitle: (row.location_title as string) ?? "",
    });
  }

  return Response.json({ reviews });
}
