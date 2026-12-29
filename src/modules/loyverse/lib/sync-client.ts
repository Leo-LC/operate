/**
 * Client-side driver for POST /api/loyverse/sync.
 *
 * The server-side sync is budget-bounded and resumable:
 * - 409 → another run is active (other tab / other user). Poll /status until
 *   it ends, then continue.
 * - 202 → the pass hit its wall-time budget; it stopped CLEANLY with progress.
 *   Re-POST with resume=<run_id> — done tasks are skipped server-side, so each
 *   pass makes forward progress.
 * - 200 → completed or failed (per-unit errors are in the result).
 *
 * This keeps long syncs (multi-day ranges, backfills) under control in the UI:
 * the button stays honest ("Sync 43/120…") and a navigation away no longer
 * leaves an orphaned half-finished request — the next sync resumes it.
 */

import type { SyncProgress } from "../types";

export type RunLoyverseSyncResult = {
  ok: boolean;
  /** Final run status ("completed" | "failed" | "interrupted") or "error". */
  status: string;
  error: string | null;
  progress: SyncProgress | null;
  /** Data written by the run (état des lieux du pull), null when unknown. */
  totalSnapshots: number | null;
  /** Tasks that errored across passes, null when unknown. */
  errors: number | null;
};

type Opts = {
  /** Called whenever the server reports progress (done/total tasks). */
  onProgress?: (p: SyncProgress) => void;
  /** Hard cap on total wall time (default 15 min). */
  maxWallMs?: number;
  /** Poll interval while waiting for a foreign active run. */
  pollMs?: number;
};

const MAX_PASSES = 40;

export async function runLoyverseSync(
  body: Record<string, unknown> = {},
  opts: Opts = {},
): Promise<RunLoyverseSyncResult> {
  const start = Date.now();
  const maxWallMs = opts.maxWallMs ?? 15 * 60 * 1000;
  const pollMs = opts.pollMs ?? 4_000;
  let resume: string | undefined;
  let lastProgress: SyncProgress | null = null;

  for (let pass = 0; pass < MAX_PASSES; pass++) {
    if (Date.now() - start > maxWallMs) {
      return {
        ok: false,
        status: "error",
        error: "Synchronisation trop longue — réessayer pour reprendre là où elle s'est arrêtée",
        progress: lastProgress,
        totalSnapshots: null,
        errors: null,
      };
    }

    const res = await fetch("/api/loyverse/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, ...(resume ? { resume } : {}) }),
    }).catch(() => null);

    if (!res) {
      return { ok: false, status: "error", error: "Réseau indisponible", progress: lastProgress, totalSnapshots: null, errors: null };
    }

    const json = (await res.json().catch(() => ({}))) as {
      error?: string;
      run_id?: string;
      status?: string;
      progress?: SyncProgress;
      total_snapshots?: number;
      error_tasks?: number;
    };

    if (json.progress) {
      lastProgress = json.progress;
      opts.onProgress?.(json.progress);
    }

    // Another run is active — wait for it to finish, then take over.
    if (res.status === 409) {
      const waited = await waitForNoActiveRun(pollMs, Math.min(maxWallMs - (Date.now() - start), 10 * 60 * 1000));
      if (!waited) {
        return {
          ok: false,
          status: "error",
          error: "Une synchronisation est déjà en cours (autre onglet ?) — réessayer dans un instant",
          progress: lastProgress,
          totalSnapshots: null,
          errors: null,
        };
      }
      continue; // fresh POST: our sync re-plans and skips whatever is done
    }

    // Budget hit — the server stopped cleanly; resume where it left off.
    if (res.status === 202) {
      resume = json.run_id;
      continue;
    }

    if (!res.ok) {
      return { ok: false, status: "error", error: json.error ?? `Sync failed (HTTP ${res.status})`, progress: lastProgress, totalSnapshots: null, errors: null };
    }

    return {
      ok: json.status !== "failed",
      status: json.status ?? "completed",
      error: json.error ?? null,
      progress: lastProgress,
      totalSnapshots: typeof json.total_snapshots === "number" ? json.total_snapshots : null,
      errors: typeof json.error_tasks === "number" ? json.error_tasks : (lastProgress?.error_tasks ?? null),
    };
  }

  return { ok: false, status: "error", error: "Synchronisation incomplète — réessayer", progress: lastProgress, totalSnapshots: null, errors: null };
}

async function waitForNoActiveRun(pollMs: number, deadlineMs: number): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < deadlineMs) {
    await sleep(pollMs);
    try {
      const res = await fetch("/api/loyverse/status", { cache: "no-store" });
      const json = (await res.json()) as { last_run?: { status?: string } | null };
      const status = json.last_run?.status;
      if (status !== "running") return true;
    } catch {
      // transient — keep polling until the deadline
    }
  }
  return false;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
