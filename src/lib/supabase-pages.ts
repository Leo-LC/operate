/**
 * Pagination Supabase : PostgREST plafonne le nombre de lignes renvoyées par
 * requête (~1000 sur Supabase) — un `.limit(20000)` tronque silencieusement
 * au-delà. Ce helper boucle sur `.range(from, to)` jusqu'à épuisement.
 */

type Page<T> = { data: T[] | null; error: { message: string } | null };

export async function fetchAllPages<T>(
  page: (from: number, to: number) => PromiseLike<Page<T>>,
  pageSize = 1000,
): Promise<T[]> {
  const all: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await page(from, from + pageSize - 1);
    if (error) throw new Error(error.message);
    all.push(...(data ?? []));
    if (!data || data.length < pageSize) break;
  }
  return all;
}
