// One-shot : recalcule challenge_counters depuis loyverse_daily_snapshots
// (syncChallengesFromLoyverse, force=true) et montre AVANT/APRÈS par location
// (totaux mensuels), plus les dates manquantes de snapshots sur le mois.
//
// Usage: npx tsx scripts/resync-challenge-counters.ts [mois YYYY-MM ...]
//        (défaut: mois précédent + mois courant, heure Bangkok)
//        --check : diagnostic seul, aucune écriture.

import { getSupabaseServerClient } from "@/lib/supabase-server";
import { DEFAULT_ORG_ID } from "@/lib/constants";
import { syncChallengesFromLoyverse } from "@/modules/challenges/lib/sync-from-loyverse";
import { bangkokMonth, previousMonth } from "@/lib/dates";

if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
  console.error("SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY manquants");
  process.exit(1);
}

async function diagnose(month: string, label = "AVANT") {
  const supabase = getSupabaseServerClient();
  const monthStart = `${month}-01`;
  const nextMonth =
    month.slice(5, 7) === "12"
      ? `${Number(month.slice(0, 4)) + 1}-01-01`
      : `${month.slice(0, 5)}${String(Number(month.slice(5, 7)) + 1).padStart(2, "0")}-01`;

  const [snapRes, counterRes, locRes] = await Promise.all([
    supabase
      .from("loyverse_daily_snapshots")
      .select("location_id, date, tickets_sold, snacks_sold, unmapped_line_items")
      .gte("date", monthStart)
      .lt("date", nextMonth),
    supabase
      .from("challenge_counters")
      .select("location_id, entry_count, snacks_sold")
      .eq("organization_id", DEFAULT_ORG_ID)
      .eq("month", month),
    supabase.from("locations").select("id, name").eq("organization_id", DEFAULT_ORG_ID),
  ]);
  if (snapRes.error) throw snapRes.error;
  if (counterRes.error) throw counterRes.error;

  const locNames = new Map((locRes.data ?? []).map((l) => [l.id as string, l.name as string]));
  const daysInMonth = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();
  const allDays = Array.from({ length: daysInMonth }, (_, i) => i + 1);

  // Somme snapshots par location + dates présentes + unmapped
  const snapAgg = new Map<string, { ec: number; ss: number; days: Set<number>; unmapped: number }>();
  let nullLocCount = 0;
  for (const s of snapRes.data ?? []) {
    const locId = s.location_id as string | null;
    if (!locId) {
      nullLocCount++;
      continue;
    }
    const day = Number((s.date as string).slice(8, 10));
    const e = snapAgg.get(locId) ?? { ec: 0, ss: 0, days: new Set<number>(), unmapped: 0 };
    e.ec += Number(s.tickets_sold ?? 0);
    e.ss += Number(s.snacks_sold ?? 0);
    e.days.add(day);
    e.unmapped += Number(s.unmapped_line_items ?? 0);
    snapAgg.set(locId, e);
  }
  if (nullLocCount > 0) console.log(`⚠️  ${nullLocCount} snapshot(s) sans location_id (ignorés)`);

  const byLoc = new Map<string, { counter: number | null; snap: number | null; missingDays: number[]; unmapped: number }>();
  for (const [locId, e] of Array.from(snapAgg.entries())) {
    byLoc.set(locId, { counter: null, snap: e.ec, missingDays: allDays.filter((d) => !e.days.has(d)), unmapped: e.unmapped });
  }
  for (const c of counterRes.data ?? []) {
    const found = byLoc.get(c.location_id as string);
    if (found) found.counter = Number(c.entry_count ?? 0);
    else byLoc.set(c.location_id as string, { counter: Number(c.entry_count ?? 0), snap: null, missingDays: allDays, unmapped: 0 });
  }

  console.log(`\n=== ${month} — ${label} ===`);
  for (const [locId, r] of Array.from(byLoc.entries()).sort(([a], [b]) => (locNames.get(a) ?? a).localeCompare(locNames.get(b) ?? b))) {
    const name = locNames.get(locId) ?? locId;
    const flag = r.counter !== r.snap ? "❌" : "✅";
    const parts = [`counters=${r.counter ?? "—"} / snapshots=${r.snap ?? "aucun snapshot"}`];
    if (r.missingDays.length) parts.push(`jours manquants: ${r.missingDays.join(",")}`);
    if (r.unmapped > 0) parts.push(`unmapped_lines=${r.unmapped}`);
    console.log(`${flag} ${name}: ${parts.join(" | ")}`);
  }
}

async function main() {
  const argv = process.argv.slice(2);
  const checkOnly = argv.includes("--check");
  const monthArgs = argv.filter((a) => a !== "--check");
  const today = bangkokMonth();
  const months = monthArgs.length > 0 ? monthArgs : [previousMonth(today), today];
  for (const m of months) {
    if (!/^\d{4}-\d{2}$/.test(m)) throw new Error(`Mois invalide ${m} — attendu YYYY-MM`);
  }

  for (const m of months) await diagnose(m);
  if (checkOnly) return;

  for (const m of months) {
    console.log(`\n=== Resync force=true ${m} ===`);
    const result = await syncChallengesFromLoyverse(m, { dryRun: false, force: true });
    console.log(`upserted=${result.location_upserted} skipped=${result.location_skipped} errors=${result.errors.length}`);
    if (result.errors.length) console.log(result.errors.join("\n"));
  }

  for (const m of months) await diagnose(m, "APRÈS");
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
