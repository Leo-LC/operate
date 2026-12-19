// One-shot : re-synchronise les snapshots Loyverse des 30 derniers jours
// (nouvelle règle : les entrées gratuites "Kid Free" ne comptent plus comme
// visiteurs) puis recalcule challenge_counters pour les mois couverts.
//
// Usage: npx tsx scripts/resync-snapshots-kid-free.ts

import { syncAllLoyverse } from "@/modules/loyverse/lib/sync";
import { syncChallengesFromLoyverse } from "@/modules/challenges/lib/sync-from-loyverse";
import { bangkokToday } from "@/lib/dates";

async function main() {
  const today = bangkokToday();
  console.log(`Resync snapshots 30 jours (jusqu'à ${today})…`);
  // Script local (pas de limite serverless) : budget large pour couvrir les
  // 30 jours en un seul passage — le budget par défaut (240s) est prévu pour
  // les routes Vercel.
  const result = await syncAllLoyverse({ triggeredBy: "manual", force: true, days: 30, budgetMs: 60 * 60 * 1000 });
  console.log(`status=${result.status} total_snapshots=${result.total_snapshots}`);
  if (result.error) console.log(`error: ${result.error}`);
  if (result.status === "interrupted") {
    console.log("Interrompue avant la fin — relancer avec resume=" + result.run_id);
  }

  // Mois couverts par la fenêtre : en principe le mois courant + le précédent.
  const months = Array.from(new Set(
    Array.from({ length: 30 }, (_, i) => {
      const d = new Date(`${today}T12:00:00Z`);
      d.setUTCDate(d.getUTCDate() - i);
      return d.toISOString().slice(0, 7);
    }),
  ));
  for (const m of months) {
    const r = await syncChallengesFromLoyverse(m, { dryRun: false, force: true });
    console.log(`counters ${m}: upserted=${r.location_upserted} skipped=${r.location_skipped} errors=${r.errors.length}`);
    for (const e of r.errors) console.log(`  ! ${e}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
