import { syncAllChallenges } from "@/modules/challenges/lib/sync-all";
import { verifyCronAuth, recordCronRun } from "@/lib/cron";
import { getSupabaseServerClient } from "@/lib/supabase-server";

/**
 * Bearer-triggered pipeline runner — no longer scheduled (the vercel.json cron
 * was removed; the owner refreshes manually via "Refresh all data"). The route
 * stays for retroactive runs and scripted triggers: sheets → Loyverse →
 * write-back → counters → reviews → finance mirror.
 *
 * Optional `?since=YYYY-MM-DD` (Bangkok): retroactive mode — rewrites Loyverse
 * snapshots with force=true from `since` to today and replays the write-back
 * over the range (capped at 30 days). Use after a mapping change or to re-heal
 * a damaged range, e.g. `POST /api/cron/challenges-sync?since=2026-12-01`.
 */
//
// The full pipeline takes 2–5+ minutes (observed in cron_runs) — the function
// needs an explicit maxDuration or the platform kills it mid-run.
export const maxDuration = 300;

async function handleCron(request: Request) {
  const authErr = verifyCronAuth(request);
  if (authErr) return authErr;
  const startedAt = new Date();
  const url = new URL(request.url);
  const since = url.searchParams.get("since") ?? undefined;
  if (since && !/^\d{4}-\d{2}-\d{2}$/.test(since)) {
    return Response.json({ error: "Invalid since — expected YYYY-MM-DD" }, { status: 400 });
  }
  try {
    const result = await syncAllChallenges({ triggeredBy: "cron", since });
    // Best effort: Vercel never reads this JSON, so a failed daily run would
    // otherwise be silent. Never throws (see recordCronRun).
    await recordCronRun(getSupabaseServerClient(), { job: "challenges-sync", ok: result.ok, startedAt, result });
    return Response.json(result, { status: result.ok ? 200 : 500 });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await recordCronRun(getSupabaseServerClient(), { job: "challenges-sync", ok: false, startedAt, result: { error: msg } });
    return Response.json({ error: msg }, { status: 500 });
  }
}

export async function GET(request: Request) {
  return handleCron(request);
}

export async function POST(request: Request) {
  return handleCron(request);
}
