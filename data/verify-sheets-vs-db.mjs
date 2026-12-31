/**
 * Verify that the DB has every row/value the 2026 Google Sheets hold.
 * Read-only: reads each location's DAILY_ENTRIES tab via the org's OAuth token
 * and diffs it against daily_entries. Prints a per-shop report.
 *
 * Run: node data/verify-sheets-vs-db.ts
 */
import { readFileSync } from "fs";

const env = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split("\n")
    .filter((l) => l.includes("=") && !l.trim().startsWith("#"))
    .map((l) => {
      const i = l.indexOf("=");
      const k = l.slice(0, i).trim();
      let v = l.slice(i + 1).trim();
      if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
      return [k, v];
    }),
);

const SB_URL = env.SUPABASE_URL;
const SB_KEY = env.SUPABASE_SERVICE_ROLE_KEY;

// Legacy 2026 sheet headers → renamed DB columns (post 2027 migration).
const IMPORT_COLUMNS = [
  ["sales_drinks_net", "sales_drinks_ttc"],
  ["sales_ticket_net", "sales_ticket_ttc"],
  ["sales_snack_net", "sales_snack_ttc"],
  ["sales_goodies_net", "sales_merchandise_ttc"],
  ["sales_card_surcharge", "sales_card_surcharge"],
  ["vat_7", "vat_amount"],
  ["payment_cash", "payment_cash"],
  ["payment_scan", "payment_qr"],
  ["payment_credit_card", "payment_credit_card"],
  ["exp_staff_food_cash", "exp_staff_meals_cash"],
  ["exp_drinks_cash", "exp_fnb_cash"],
  ["exp_goodies_cash", "exp_merchandise_cash"],
  ["exp_animals_cash", "exp_animal_care_cash"],
  ["exp_supply_cash", "exp_supplies_maintenance_cash"],
  ["exp_boss_fees_cash", "exp_boss_fees_cash"],
  ["exp_other_cash", "exp_other_cash"],
  ["exp_makro_bank", "exp_makro_bank"],
  ["exp_other_bank", "exp_other_bank"],
  ["hr_salary_cash", "hr_salary_cash"],
  ["hr_salary_bank", "hr_salary_bank"],
  ["hr_challenge_cash", "hr_challenge_cash"],
  ["hr_service_charge_cash", "hr_service_charge_cash"],
  ["hr_accompte_cash", "hr_advance_cash"],
  ["cash_end_day", "cash_end_day"],
  ["cash_to_boss", "cash_deposits"],
  ["cash_safe", "cash_safe"],
];
// Fields owned by Loyverse write-back: the DB is the source of truth there and
// the sheet may legitimately be stale — diffs are informational, not errors.
const LOYVERSE_OWNED = new Set([
  "sales_drinks_ttc", "sales_ticket_ttc", "sales_snack_ttc", "sales_merchandise_ttc",
  "sales_card_surcharge", "vat_amount", "payment_cash", "payment_qr", "payment_credit_card",
]);

function parseNumeric(raw) {
  const s = (raw ?? "").trim().replace(/[^\d.,-]/g, "");
  if (!s || s === "-") return 0;
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  if (lastComma > lastDot) return parseFloat(s.replace(/\./g, "").replace(",", ".")) || 0;
  return parseFloat(s.replace(/,/g, "")) || 0;
}

const MONTH_MAP = { jan:"01", feb:"02", mar:"03", apr:"04", may:"05", jun:"06", jul:"07", aug:"08", sep:"09", oct:"10", nov:"11", dec:"12" };
function parseDate(raw) {
  const s = raw.trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const dmy = s.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (dmy) { const m = MONTH_MAP[dmy[2].toLowerCase().slice(0, 3)]; if (m) return `${dmy[3]}-${m}-${dmy[1].padStart(2, "0")}`; }
  const slashDmy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (slashDmy) return `${slashDmy[3]}-${slashDmy[2].padStart(2, "0")}-${slashDmy[1].padStart(2, "0")}`;
  const slashYmd = s.match(/^(\d{4})\/(\d{2})\/(\d{2})$/);
  if (slashYmd) return `${slashYmd[1]}-${slashYmd[2]}-${slashYmd[3]}`;
  const mdy = s.match(/^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/);
  if (mdy) { const m = MONTH_MAP[mdy[1].toLowerCase().slice(0, 3)]; if (m) return `${mdy[3]}-${m}-${mdy[2].padStart(2, "0")}`; }
  return null;
}

async function sb(path) {
  const res = await fetch(`${SB_URL}/rest/v1/${path}`, {
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` },
  });
  if (!res.ok) throw new Error(`Supabase ${res.status}: ${await res.text()}`);
  return res.json();
}

async function getAccessToken() {
  const orgs = await sb("organizations?select=id,google_refresh_token,google_access_token,google_token_expires_at");
  const org = orgs[0];
  const rawExpires = String(org.google_token_expires_at ?? "");
  const expires = /^\d+$/.test(rawExpires) ? Number(rawExpires) : Date.parse(rawExpires);
  if (org.google_access_token && expires && expires > Date.now() + 60_000) {
    console.log("Reusing cached access token.");
    return org.google_access_token;
  }
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      refresh_token: org.google_refresh_token,
      grant_type: "refresh_token",
    }),
  });
  if (!res.ok) throw new Error(`Token refresh failed ${res.status}: ${await res.text()}`);
  const tok = await res.json();
  console.log("Refreshed access token.");
  return tok.access_token;
}

function parseSheetTab(values) {
  const headerRowIndex = values.slice(0, 5).findIndex((row) => row.some((c) => (c ?? "").trim().toLowerCase() === "date"));
  if (headerRowIndex === -1) throw new Error("Header row with 'date' not found in first 5 rows");
  const headers = values[headerRowIndex].map((h) => (h ?? "").trim().toLowerCase());
  const rows = [];
  for (let i = headerRowIndex + 1; i < values.length; i++) {
    const cells = values[i] ?? [];
    const rawDate = String(cells[headers.indexOf("date")] ?? "").trim();
    if (!rawDate || rawDate === "YYYY-MM-DD") continue;
    const entryDate = parseDate(rawDate);
    if (!entryDate) continue;
    const vals = {};
    for (const [sheetHeader, dbCol] of IMPORT_COLUMNS) vals[dbCol] = parseNumeric(String(cells[headers.indexOf(sheetHeader)] ?? ""));
    if (!IMPORT_COLUMNS.some(([, dbCol]) => vals[dbCol] !== 0)) continue; // empty row
    rows.push({ entry_date: entryDate, values: vals });
  }
  return rows;
}

const today = new Date().toISOString().split("T")[0];
const report = [];

const [token, locations] = await Promise.all([getAccessToken(), sb("locations?select=id,name,google_sheet_id,is_active&order=name")]);

for (const loc of locations) {
  const entry = { shop: loc.name, sheet_id: loc.google_sheet_id ?? null, ok: false };
  if (!loc.google_sheet_id) { entry.error = "no google_sheet_id"; report.push(entry); continue; }

  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${loc.google_sheet_id}/values/DAILY_ENTRIES`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) { entry.error = `Sheets API ${res.status}`; report.push(entry); continue; }
  const sheet = await res.json();

  let parsed;
  try { parsed = parseSheetTab(sheet.values ?? []); } catch (e) { entry.error = String(e.message ?? e); report.push(entry); continue; }

  const db = await sb(`daily_entries?select=entry_date,${IMPORT_COLUMNS.map(([, db]) => db).join(",")}&location_id=eq.${loc.id}&order=entry_date`);
  const dbMap = new Map(db.map((r) => [r.entry_date, r]));

  const past = parsed.filter((r) => r.entry_date < today);
  const future = parsed.length - past.length;
  const missingInDb = past.filter((r) => !dbMap.has(r.entry_date)).map((r) => r.entry_date);

  let valueMismatches = 0;
  let loyverseInfo = 0;
  const samples = [];
  for (const r of past) {
    const d = dbMap.get(r.entry_date);
    if (!d) continue;
    for (const [, col] of IMPORT_COLUMNS) {
      const sheetVal = r.values[col];
      const dbVal = Number(d[col] ?? 0);
      if (Math.abs(sheetVal - dbVal) > 0.005) {
        if (LOYVERSE_OWNED.has(col)) { loyverseInfo++; continue; }
        valueMismatches++;
        if (samples.length < 5) samples.push(`${r.entry_date} ${col}: sheet=${sheetVal} db=${dbVal}`);
      }
    }
  }

  const dbOnly = db.filter((r) => !parsed.some((p) => p.entry_date === r.entry_date)).length;
  Object.assign(entry, {
    ok: missingInDb.length === 0 && valueMismatches === 0,
    sheet_rows_meaningful: parsed.length,
    sheet_rows_future_or_today: future,
    db_rows: db.length,
    db_only_dates: dbOnly,
    missing_in_db: missingInDb,
    value_mismatches: valueMismatches,
    loyverse_owned_diffs_info: loyverseInfo,
    samples,
  });
  report.push(entry);
}

console.log("\n=== SHEETS 2026 vs DB daily_entries — verification report ===");
for (const r of report) {
  console.log(`\n[${r.shop}] ${r.ok ? "OK ✅" : "ISSUES ⚠️"}  (sheet_id: ${r.sheet_id ?? "—"})`);
  if (r.error) { console.log(`  ERROR: ${r.error}`); continue; }
  console.log(`  sheet meaningful rows: ${r.sheet_rows_meaningful} (ignored future/today: ${r.sheet_rows_future_or_today}) | db rows: ${r.db_rows} | db-only dates: ${r.db_only_dates}`);
  if (r.loyverse_owned_diffs_info) console.log(`  ℹ️  ${r.loyverse_owned_diffs_info} diffs on Loyverse-owned fields — DB follows Loyverse, sheet is stale (informational)`);
  if (r.missing_in_db?.length) console.log(`  MISSING IN DB: ${r.missing_in_db.join(", ")}`);
  if (r.value_mismatches) { console.log(`  VALUE MISMATCHES: ${r.value_mismatches}`); for (const s of r.samples) console.log(`    ${s}`); }
}
const bad = report.filter((r) => !r.ok).length;
console.log(`\n${bad === 0 ? "ALL SHOPS VERIFIED ✅" : `${bad}/${report.length} shops with issues ⚠️`}`);
