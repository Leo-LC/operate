import { getAccountsAsync, isLoyverseConfiguredAsync } from "@/lib/loyverse/accounts-server";
import { LoyverseApiError } from "@/lib/loyverse/client";
import { invalidateServerCache } from "@/lib/server-cache";
import { requireLoyverseSync } from "@/modules/loyverse/lib/guard";
import { syncAllLoyverse, SYNC_BUDGET_MS_DEFAULT } from "@/modules/loyverse/lib/sync";

/** La sync réécrit les snapshots/receipts : toutes les caches loyverse tombent. */
function invalidateLoyverseCache() {
  invalidateServerCache("loyverse:");
}

/**
 * The sync is budget-bounded (~250s) and resumable: a pass that hits the
 * budget returns 202 with progress and run_id — the client re-POSTs with
 * resume=<run_id> to continue. A run already active elsewhere (DB-enforced
 * single-flight) answers 409 instead of stacking a duplicate execution.
 */
export const maxDuration = 300;

const SYNC_BUDGET_MS = Math.min(SYNC_BUDGET_MS_DEFAULT + 10_000, 280_000);

async function runSync(request: Request, bodyOverride?: Record<string, unknown>) {
  const guard = await requireLoyverseSync();
  if (!guard.ok) return guard.response;

  if (!(await isLoyverseConfiguredAsync())) {
    return Response.json(
      { error: "Loyverse not configured. Add accounts via /api/loyverse/accounts or LOYVERSE_ACCOUNTS." },
      { status: 503 },
    );
  }

  const raw = bodyOverride ?? (await request.json().catch(() => ({})));
  const dates: string[] | undefined = Array.isArray(raw?.dates) ? raw.dates : undefined;
  const days: number | undefined = typeof raw?.days === "number" ? raw.days : raw?.days ? Number(raw.days) : undefined;
  const backfill: boolean | undefined = raw?.backfill === true;
  const force: boolean | undefined = raw?.force === true;
  const resume: string | undefined = typeof raw?.resume === "string" ? raw.resume : undefined;

  try {
    // Chaque passe écrit dans la base : les caches tombent avant la réponse,
    // qu'elle soit complète (200), interrompue proprement (202) ou refusée
    // (409 — une autre run active, rien écrit mais on purge par sécurité).
    const result = await syncAllLoyverse({ triggeredBy: "manual", dates, days, backfill, force, resume, budgetMs: SYNC_BUDGET_MS });
    invalidateLoyverseCache();
    if (result.status === "running") {
      // Another run is active (another tab / another user / cron). The client
      // polls /api/loyverse/status and resumes when the coast is clear.
      return Response.json(result, { status: 409 });
    }
    if (result.status === "interrupted") {
      // Budget reached, clean stop with progress — NOT a timeout kill.
      return Response.json(result, { status: 202 });
    }
    return Response.json(result);
  } catch (err) {
    const message = err instanceof LoyverseApiError ? err.message : err instanceof Error ? err.message : String(err);
    const status = err instanceof LoyverseApiError ? err.status : 500;
    return Response.json({ error: message }, { status: status >= 500 ? 500 : status });
  }
}

export async function POST(request: Request) {
  return runSync(request);
}

export async function GET(request: Request) {
  const guard = await requireLoyverseSync();
  if (!guard.ok) return guard.response;

  const url = new URL(request.url);
  const datesParam = url.searchParams.get("dates");
  const dates = datesParam ? datesParam.split(",").map((d) => d.trim()).filter(Boolean) : undefined;
  const daysParam = url.searchParams.get("days");
  const days = daysParam ? Number(daysParam) : undefined;
  const backfill = url.searchParams.get("backfill") === "true";
  const force = url.searchParams.get("force") === "true";
  const resume = url.searchParams.get("resume") ?? undefined;

  if (!(await isLoyverseConfiguredAsync())) {
    return Response.json({ error: "Loyverse not configured" }, { status: 503 });
  }

  try {
    const accounts = await getAccountsAsync();
    if (accounts.length === 0) {
      return Response.json({ error: "No accounts" }, { status: 503 });
    }
    const result = await syncAllLoyverse({ triggeredBy: "manual", dates, days, backfill, force, resume, budgetMs: SYNC_BUDGET_MS });
    invalidateLoyverseCache();
    if (result.status === "running") return Response.json(result, { status: 409 });
    if (result.status === "interrupted") return Response.json(result, { status: 202 });
    return Response.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return Response.json({ error: message }, { status: 500 });
  }
}
