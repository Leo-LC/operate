// Throwaway script: generates the Team PDF HTML for visual review.
import { writeFileSync } from "node:fs";
import { getChallengesOverview } from "@/modules/challenges/overview-data";
import { buildOverviewPrintHtml } from "@/modules/challenges/exportOverviewHtml";

async function main() {
  const month = process.argv[2] ?? "2026-12";
  const out = process.argv[3] ?? ".impeccable/review/team-pdf-preview.html";
  const locations = await getChallengesOverview(month);
  console.log(
    "shops:",
    locations.map((l) => `${l.locationTitle} (bonus ${l.totalBonus})`).join(" | "),
  );
  const html = buildOverviewPrintHtml(locations, month, { teamMode: true }).replace(
    /<script>window\.onload[\s\S]*?<\/script>/,
    "",
  );
  writeFileSync(out, html);
  console.log("written:", out);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
