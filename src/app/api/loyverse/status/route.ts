import { getAccountsAsync, isLoyverseConfiguredAsync } from "@/lib/loyverse/accounts-server";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import { requireLoyverseAccess } from "@/modules/loyverse/lib/guard";
import { markStaleRunsInterrupted } from "@/modules/loyverse/lib/sync";

export async function GET() {
  const guard = await requireLoyverseAccess();
  if (!guard.ok) return guard.response;

  const configured = await isLoyverseConfiguredAsync();
  const accounts = (await getAccountsAsync()).map((a) => ({ key: a.key, label: a.label }));

  let lastRun: Record<string, unknown> | null = null;
  let snapshotCount = 0;
  let error: string | null = null;

  if (configured) {
    try {
      const supabase = getSupabaseServerClient();
      // A lambda killed at the platform timeout leaves its run row in
      // 'running' forever — heal it before reading so the UI never shows a
      // phantom "sync in progress" (the fresh heartbeat of an ACTIVE run
      // keeps it untouched).
      await markStaleRunsInterrupted(supabase);
      const { data: run } = await supabase
        .from("loyverse_sync_runs")
        .select("*")
        .order("started_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      lastRun = run ?? null;

      if (guard.allowedLocationIds !== null && guard.allowedLocationIds.length === 0) {
        snapshotCount = 0;
      } else {
        let countQuery = supabase
          .from("loyverse_daily_snapshots")
          .select("id", { count: "exact", head: true });
        if (guard.allowedLocationIds !== null) {
          countQuery = countQuery.in("location_id", guard.allowedLocationIds);
        }
        const { count } = await countQuery;
        snapshotCount = count ?? 0;
      }
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
  }

  return Response.json({
    configured,
    accounts,
    account_count: accounts.length,
    last_run: lastRun,
    snapshot_count: snapshotCount,
    error,
  });
}
