/**
 * Tiny in-process TTL cache for read-only API routes.
 *
 * The app runs as a single Next.js server process, so a plain Map is enough
 * (same pattern as src/lib/loyverse/catalog-cache.ts). Rules:
 * - The cache key encodes the QUERY (dates, stores) AND the authorization
 *   scope where the query itself is user-dependent — the permission guard
 *   always runs before the cache, but a shared key must never leak another
 *   user's filtered payload (e.g. location-restricted dashboards).
 * - Writes (syncs, imports) invalidate by prefix: see invalidateServerCache.
 * - Short TTL only: this is a "make the same view cheap to reload" cache,
 *   not a source of truth.
 */

type Entry = { at: number; value: unknown };

const store = new Map<string, Entry>();

/** Evict anything older than 10 minutes even without invalidation. */
const MAX_AGE_MS = 10 * 60_000;

export async function withServerCache<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = store.get(key);
  if (hit && now - hit.at < ttlMs) return hit.value as T;

  const value = await load();
  store.set(key, { at: now, value });

  // Opportunistic sweep: keeps the map bounded without a timer.
  if (store.size > 500) {
    store.forEach((v, k) => {
      if (now - v.at >= MAX_AGE_MS) store.delete(k);
    });
  }
  return value;
}

/** Invalidate every entry whose key starts with `prefix` (e.g. "loyverse:"). */
export function invalidateServerCache(prefix: string): void {
  store.forEach((_, k) => {
    if (k.startsWith(prefix)) store.delete(k);
  });
}
