import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_ORG_ID } from "@/lib/constants";

/**
 * Review tables (`reviews_cache`, `location_gbp_ratings`) historically join
 * on the GBP TEXT id (`location_id = "locations/123…"`), not the internal
 * `locations.id` UUID. Migration 20260923000000 adds `location_uuid` as the
 * join key (written on every sync, backfilled for history).
 *
 * Helpers here are tolerant: they prefer `location_uuid` but keep working
 * when the migration hasn't been applied yet (or for reviews-only GBP
 * locations with no row in `locations`). Remove the fallbacks once the
 * migration is applied everywhere.
 */

export interface ReviewJoinRow {
  location_id: string;
  location_uuid?: string | null;
  location_title: string;
}

/** GBP TEXT id → internal UUID, built from `locations(id, external_id)`. */
export function buildGbpToUuidMap(
  locations: Array<{ id: string; external_id: string | null }>,
): Map<string, string> {
  const map = new Map<string, string>();
  for (const loc of locations ?? []) {
    if (loc.external_id) map.set(loc.external_id, String(loc.id));
  }
  return map;
}

/**
 * Canonical join key for a review/ratings row: the stored internal UUID when
 * present, else the UUID resolved via the GBP map for legacy rows, else the
 * GBP TEXT id (reviews-only locations with no `locations` row).
 */
export function reviewJoinKey(
  row: { location_id: string; location_uuid?: string | null },
  gbpToUuid: Map<string, string>,
): string {
  if (row.location_uuid) return row.location_uuid;
  return gbpToUuid.get(row.location_id) ?? row.location_id;
}

function isMissingColumn(error: { message: string }): boolean {
  return /location_uuid/.test(error.message);
}

/**
 * PostgREST silently caps every response (Supabase default max-rows = 1000).
 * November 2026 alone holds ~1,200 cached reviews, so a single unpaginated
 * read drops the shops whose rows sort past the cap — Laguna's card showed
 * "No data" for Nov 2026 because all its rows fell outside the first 1000.
 * Page through a select query until exhausted; on error, return the first
 * error so callers can keep their fallback logic.
 */
interface PagedResult<Row> {
  data: Row[];
  error: { message: string } | null;
}

type PageFetch<Row> = (
  from: number,
  to: number,
) => PromiseLike<{ data: Row[] | null; error: { message: string } | null }>;

const PAGE_SIZE = 1000;

export async function selectAllPages<Row>(buildPage: PageFetch<Row>): Promise<PagedResult<Row>> {
  const out: Row[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await buildPage(from, from + PAGE_SIZE - 1);
    if (error) return { data: [], error: { message: error.message } };
    out.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return { data: out, error: null };
}

export interface GbpRatingRow extends ReviewJoinRow {
  average_rating: number;
  total_review_count: number;
}

const RATINGS_WITH_UUID =
  "location_id, location_uuid, location_title, average_rating, total_review_count";
const RATINGS_LEGACY =
  "location_id, location_title, average_rating, total_review_count";

/** Prefer `location_uuid`; fall back to the legacy TEXT select pre-migration. */
export async function selectGbpRatings(
  supabase: SupabaseClient,
): Promise<GbpRatingRow[]> {
  const attempt = await selectAllPages<Record<string, unknown>>((from, to) =>
    supabase
      .from("location_gbp_ratings")
      .select(RATINGS_WITH_UUID)
      .eq("organization_id", DEFAULT_ORG_ID)
      .range(from, to),
  );
  if (!attempt.error) {
    return attempt.data.map(mapRatingRow);
  }
  if (!isMissingColumn(attempt.error)) throw new Error(attempt.error.message);
  const fallback = await selectAllPages<Record<string, unknown>>((from, to) =>
    supabase
      .from("location_gbp_ratings")
      .select(RATINGS_LEGACY)
      .eq("organization_id", DEFAULT_ORG_ID)
      .range(from, to),
  );
  if (fallback.error) throw new Error(fallback.error.message);
  return fallback.data.map(mapRatingRow);
}

function mapRatingRow(r: Record<string, unknown>): GbpRatingRow {
  return {
    location_id: String(r.location_id),
    location_uuid: (r.location_uuid as string | null) ?? null,
    location_title: String(r.location_title),
    average_rating: Number(r.average_rating),
    total_review_count: Number(r.total_review_count),
  };
}

function mapReviewRow(r: Record<string, unknown>): CachedReviewRow {
  return {
    location_id: String(r.location_id),
    location_uuid: (r.location_uuid as string | null) ?? null,
    location_title: String(r.location_title),
    star_rating: Number(r.star_rating),
    synced_at: String(r.synced_at),
  };
}

export interface CachedReviewRow extends ReviewJoinRow {
  star_rating: number;
  synced_at: string;
}

const REVIEWS_WITH_UUID =
  "location_id, location_uuid, location_title, star_rating, synced_at";
const REVIEWS_LEGACY = "location_id, location_title, star_rating, synced_at";

/** Prefer `location_uuid`; fall back to the legacy TEXT select pre-migration. */
export async function selectReviewsCache(
  supabase: SupabaseClient,
  rangeStart: string,
  rangeEnd: string,
): Promise<CachedReviewRow[]> {
  const attempt = await selectAllPages<Record<string, unknown>>((from, to) =>
    supabase
      .from("reviews_cache")
      .select(REVIEWS_WITH_UUID)
      .eq("organization_id", DEFAULT_ORG_ID)
      .gte("create_time", rangeStart)
      .lt("create_time", rangeEnd)
      .range(from, to),
  );
  if (!attempt.error) {
    return attempt.data.map(mapReviewRow);
  }
  if (!isMissingColumn(attempt.error)) throw new Error(attempt.error.message);
  const fallback = await selectAllPages<Record<string, unknown>>((from, to) =>
    supabase
      .from("reviews_cache")
      .select(REVIEWS_LEGACY)
      .eq("organization_id", DEFAULT_ORG_ID)
      .gte("create_time", rangeStart)
      .lt("create_time", rangeEnd)
      .range(from, to),
  );
  if (fallback.error) throw new Error(fallback.error.message);
  return fallback.data.map(mapReviewRow);
}
