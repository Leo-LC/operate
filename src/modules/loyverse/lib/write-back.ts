import { getSupabaseServerClient } from "@/lib/supabase-server";
import { DEFAULT_ORG_ID } from "@/lib/constants";

/** The daily_entries columns owned by Loyverse (write-back): sales, VAT and
 *  payments. The Sheets import skips exactly these when write-back is on. */
export const AUTO_FILLABLE_FIELDS = [
  "sales_drinks_ttc",
  "sales_ticket_ttc",
  "sales_snack_ttc",
  "sales_merchandise_ttc",
  "sales_card_surcharge",
  "vat_amount",
  "payment_cash",
  "payment_qr",
  "payment_credit_card",
] as const;

export function isWriteBackEnabled(): boolean {
  // Source de vérité décidée : Loyverse = ventes/paiements/TVA.
  // ON par défaut — passer LOYVERSE_WRITE_ENABLED=false pour couper explicitement.
  return process.env.LOYVERSE_WRITE_ENABLED !== "false";
}

export type WriteBackResult = {
  enabled: boolean;
  dryRun: boolean;
  date: string;
  daily_upserted: number;
  daily_skipped: number;
  errors: string[];
  details: Array<{
    store_id: string;
    location_id: string | null;
    action: "upserted" | "skipped" | "error";
    error?: string;
  }>;
};

/**
 * Replay one date's snapshot sales into daily_entries. Sales/VAT/payments
 * only — manual fields (costs, HR, cash) are preserved, and unchanged rows
 * are skipped. challenge_counters are NOT touched here: the sync pipeline
 * recomputes them from the snapshots itself (step 4), and this used to
 * duplicate that work on every run.
 */
export async function writeBackForDate(
  date: string,
  opts?: { dryRun?: boolean; force?: boolean },
): Promise<WriteBackResult> {
  const dryRun = opts?.dryRun ?? false;
  const force = opts?.force ?? false;

  if (!force && !isWriteBackEnabled()) {
    throw new Error("LOYVERSE_WRITE_ENABLED is not true — write-back is disabled (Phase 4 off).");
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error(`Invalid date ${date} — expected YYYY-MM-DD`);
  }

  const supabase = getSupabaseServerClient();

  const [snapRes, entriesRes] = await Promise.all([
    supabase.from("loyverse_daily_snapshots").select("*").eq("date", date),
    // One select for the whole date instead of one per location — the 30-day
    // window replays this per date, so keep it at ~3 queries per date.
    supabase.from("daily_entries").select("*").eq("entry_date", date),
  ]);
  if (snapRes.error) throw new Error(`Failed to load snapshots: ${snapRes.error.message}`);
  if (entriesRes.error) throw new Error(`Failed to load daily_entries: ${entriesRes.error.message}`);

  const rows = (snapRes.data ?? []).filter((r) => r.location_id);
  const existingByLocation = new Map(
    (entriesRes.data ?? []).map((e) => [e.location_id as string, e as Record<string, unknown>]),
  );

  const result: WriteBackResult = {
    enabled: isWriteBackEnabled() || force,
    dryRun,
    date,
    daily_upserted: 0,
    daily_skipped: 0,
    errors: [],
    details: [],
  };

  if (rows.length === 0) {
    return result;
  }

  // Multiple stores can share one location (each POS swap keeps the old
  // store's snapshots — retired ~Nov 2026, e.g. Samui c5fdd307… → 32aa8ff3…).
  // Upserting every snapshot with onConflict location_id,entry_date meant the
  // LAST row iterated won: the dormant zero-store could wipe the real sales
  // (Samui/Phangan 2026-11-16 zeros). One snapshot per location: the one with
  // the day's revenue (ties → first); an all-zero day still writes zeros.
  const rowsByLocation = new Map<string, (typeof rows[number])[]>();
  for (const r of rows) {
    const locId = r.location_id as string;
    const list = rowsByLocation.get(locId) ?? [];
    list.push(r);
    rowsByLocation.set(locId, list);
  }
  const picked: typeof rows = [];
  for (const list of rowsByLocation.values()) {
    const winner = list
      .map((r, i) => ({ r, i, revenue: Number(r.revenue_total ?? 0) }))
      .sort((a, b) => b.revenue - a.revenue || a.i - b.i)[0].r;
    picked.push(winner);
  }

  const upserts: Array<Record<string, unknown>> = [];

  for (const snap of picked) {
    const location_id = snap.location_id as string;
    const existingRow = existingByLocation.get(location_id);

    // Build upsert payload: overwrite auto fields from snapshot
    const payload: Record<string, unknown> = {
      organization_id: DEFAULT_ORG_ID,
      location_id,
      entry_date: date,
      updated_at: new Date().toISOString(),
    };

    const snapVals: Record<string, number> = {
      sales_drinks_ttc: Number(snap.sales_drinks_ttc ?? 0),
      sales_ticket_ttc: Number(snap.sales_ticket_ttc ?? 0),
      sales_snack_ttc: Number(snap.sales_snack_ttc ?? 0),
      sales_merchandise_ttc: Number(snap.sales_merchandise_ttc ?? 0),
      sales_card_surcharge: Number(snap.sales_card_surcharge ?? 0),
      vat_amount: Number(snap.vat_amount ?? 0),
      payment_cash: Number(snap.payment_cash ?? 0),
      payment_qr: Number(snap.payment_qr ?? 0),
      payment_credit_card: Number(snap.payment_credit_card ?? 0),
    };

    for (const f of AUTO_FILLABLE_FIELDS) {
      payload[f] = snapVals[f] ?? 0;
    }

    // Idempotency: skip if existing auto fields already match snapshot
    if (existingRow) {
      let same = true;
      for (const f of AUTO_FILLABLE_FIELDS) {
        const existingVal = Number(existingRow[f] ?? 0);
        const newVal = Number(payload[f] ?? 0);
        if (existingVal !== newVal) {
          same = false;
          break;
        }
      }
      if (same) {
        result.daily_skipped++;
        result.details.push({ store_id: snap.store_id as string, location_id, action: "skipped" });
        continue;
      }
    }

    // Upsert: keep manual fields (exp_*, hr_*, …) from the existing row —
    // only the AUTO_FILLABLE_FIELDS above come from Loyverse.
    const upsertRow: Record<string, unknown> = { ...payload };
    if (existingRow) {
      for (const [k, v] of Object.entries(existingRow)) {
        if (!(k in upsertRow) && k !== "id" && k !== "created_at") {
          upsertRow[k] = v;
        }
      }
    } else {
      upsertRow.created_at = new Date().toISOString();
    }
    upserts.push(upsertRow);
    result.daily_upserted++;
    result.details.push({ store_id: snap.store_id as string, location_id, action: "upserted" });
  }

  if (!dryRun && upserts.length > 0) {
    const { error: upsertErr } = await supabase
      .from("daily_entries")
      .upsert(upserts as never, { onConflict: "location_id,entry_date" });
    if (upsertErr) {
      const msg = upsertErr.message;
      result.errors.push(`${upserts.length} row(s) for ${date}: ${msg}`);
      for (const u of upserts) {
        result.details.push({
          store_id: "",
          location_id: u.location_id as string,
          action: "error",
          error: msg,
        });
      }
    }
  }

  return result;
}

export async function writeBackForDates(
  dates: string[],
  opts?: { dryRun?: boolean; force?: boolean },
): Promise<WriteBackResult[]> {
  const results: WriteBackResult[] = [];
  for (const d of dates) {
    const r = await writeBackForDate(d, opts);
    results.push(r);
  }
  return results;
}
