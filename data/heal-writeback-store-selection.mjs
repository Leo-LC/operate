/**
 * One-off heal: daily_entries AUTO fields (Loyverse-owned sales/VAT/payments)
 * must match the winner snapshot per location+date (the snapshot with the
 * day's revenue — each location has a dormant legacy store whose all-zero
 * snapshots used to overwrite the real values in the old last-wins upsert).
 *
 * Mirrors the fixed write-back selection in src/modules/loyverse/lib/write-back.ts.
 * Only AUTO_FILLABLE_FIELDS are written; manual fields are never touched.
 *
 * Run: node data/heal-writeback-store-selection.mjs [--dry]
 */
import { readFileSync } from "fs";

const dry = process.argv.includes("--dry");
const env = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split("\n")
    .filter((l) => l.includes("=") && !l.trim().startsWith("#"))
    .map((l) => {
      const i = l.indexOf("=");
      let v = l.slice(i + 1).trim();
      if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
      return [l.slice(0, i).trim(), v];
    }),
);
const H = { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`, "Content-Type": "application/json" };
const SB = env.SUPABASE_URL;

// PostgREST caps responses at 1000 rows — page through with Range headers.
async function fetchAll(path) {
  const out = [];
  let offset = 0;
  for (;;) {
    const res = await fetch(`${SB}/rest/v1/${path}`, { headers: { ...H, Range: `${offset}-${offset + 999}` } });
    if (!res.ok) throw new Error(`Supabase ${res.status}: ${await res.text()}`);
    const rows = await res.json();
    out.push(...rows);
    if (rows.length < 1000) return out;
    offset += 1000;
  }
}

const AUTO_FIELDS = [
  "sales_drinks_ttc", "sales_ticket_ttc", "sales_snack_ttc", "sales_merchandise_ttc",
  "sales_card_surcharge", "vat_amount", "payment_cash", "payment_qr", "payment_credit_card",
];

const [snaps, entries, orgs] = await Promise.all([
  fetchAll(`loyverse_daily_snapshots?select=id,location_id,store_id,date,revenue_total,receipt_count,${AUTO_FIELDS.join(",")}&order=date.asc`),
  fetchAll(`daily_entries?select=location_id,entry_date,${AUTO_FIELDS.join(",")}&order=entry_date.asc`),
  fetchAll(`organizations?select=id&limit=1`),
]);

// Winner per location+date: highest revenue_total, ties → earliest id (stable).
const winners = new Map(); // `${location_id}|${date}` -> snapshot
for (const s of snaps) {
  if (!s.location_id) continue;
  const key = `${s.location_id}|${s.date}`;
  const cur = winners.get(key);
  if (!cur || Number(s.revenue_total ?? 0) > Number(cur.revenue_total ?? 0)) winners.set(key, s);
}

const entryMap = new Map(entries.map((e) => [`${e.location_id}|${e.entry_date}`, e]));
const toFix = [];
for (const [key, snap] of winners) {
  const existing = entryMap.get(key);
  if (!existing) continue; // write-back only updates existing rows (never creates)
  // Heal ONLY unambiguous corruption: the row is entirely zero while the
  // winning snapshot recorded real activity (receipts/revenue). Historical
  // rows where DB and snapshot merely differ were imported/reconciled from
  // the sheets — the DB stays authoritative there (legacy snapshots carry
  // mapping bugs, e.g. 70k THB drink days).
  const allZero = AUTO_FIELDS.every((f) => Math.abs(Number(existing[f] ?? 0)) < 0.005);
  const snapHasRevenue = Number(snap.revenue_total ?? 0) > 0.005 || Number(snap.receipt_count ?? 0) > 0;
  if (!allZero || !snapHasRevenue) continue;
  const vals = Object.fromEntries(AUTO_FIELDS.map((f) => [f, Number(snap[f] ?? 0)]));
  const diff = AUTO_FIELDS.filter((f) => Math.abs(Number(existing[f] ?? 0) - vals[f]) > 0.005);
  if (diff.length === 0) continue;
  toFix.push({ key, date: snap.date, location_id: snap.location_id, store_id: snap.store_id, diff, vals });
}

console.log(`Rows needing heal: ${toFix.length}`);
for (const f of toFix) {
  const set = Object.fromEntries(f.diff.map((c) => [c, f.vals[c]]));
  console.log(`  ${f.date} ${f.store_id.slice(0, 8)}… ${f.diff.map((c) => `${c}: ${set[c]}`).join(", ")}`);
  if (dry) continue;
  const res = await fetch(`${SB}/rest/v1/daily_entries?location_id=eq.${f.location_id}&entry_date=eq.${f.date}`, {
    method: "PATCH",
    headers: H,
    body: JSON.stringify({ ...set, updated_at: new Date().toISOString() }),
  });
  if (!res.ok) console.error(`  PATCH failed ${res.status}: ${await res.text()}`);
}
console.log(dry ? "DRY RUN — nothing written." : "Heal done.");
