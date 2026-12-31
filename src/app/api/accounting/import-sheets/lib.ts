import type { SupabaseClient } from "@supabase/supabase-js";
import { writeAuditLog } from "@/modules/admin/lib/audit";
import { DEFAULT_ORG_ID } from "@/lib/constants";
import {
  detectSheetLayout,
  requiredHeadersFor,
  type SheetLayout,
  type SheetField,
} from "@/app/api/accounting/import/columns";
import { AUTO_FILLABLE_FIELDS, isWriteBackEnabled, writeBackForDates } from "@/modules/loyverse/lib/write-back";

/**
 * Columns owned by Loyverse (write-back). When write-back is enabled the
 * Sheets import must never touch them: staff keep sales cells empty, and an
 * empty cell used to overwrite the Loyverse-written sales with 0 — the
 * write-back only replays J and J-1, so older days stayed zeroed (the Ko
 * Samui December 2026 revenue bug). With write-back enabled, imported dates
 * get their sales replayed from the snapshots right after the upsert.
 */
const LOYVERSE_OWNED_FIELDS = new Set<string>(AUTO_FILLABLE_FIELDS);
const SHEET_OWNED_COLUMNS_CACHE = new Map<SheetLayout, Array<{ sheet: string; db: SheetField }>>();
function sheetOwnedColumns(layout: SheetLayout) {
  let cols = SHEET_OWNED_COLUMNS_CACHE.get(layout);
  if (!cols) {
    cols = layout.columns.filter((c) => !LOYVERSE_OWNED_FIELDS.has(c.db));
    SHEET_OWNED_COLUMNS_CACHE.set(layout, cols);
  }
  return cols;
}

export function parseNumeric(raw: string): number {
  const s = (raw ?? "").trim().replace(/[^\d.,-]/g, "");
  if (!s || s === "-") return 0;
  // Thousands separators vs decimal comma: "1,500" (groups of exactly 3)
  // is thousands; "1234,56" / "1.234,56" are European decimals. Sheets
  // render formatted values, so both forms can appear in the same column.
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) {
    return parseFloat(s.replace(/,/g, "")) || 0;
  }
  const lastComma = s.lastIndexOf(",");
  const lastDot   = s.lastIndexOf(".");
  if (lastComma > lastDot) {
    return parseFloat(s.replace(/\./g, "").replace(",", ".")) || 0;
  }
  return parseFloat(s.replace(/,/g, "")) || 0;
}

const MONTH_MAP: Record<string, string> = {
  jan:"01", feb:"02", mar:"03", apr:"04", may:"05", jun:"06",
  jul:"07", aug:"08", sep:"09", oct:"10", nov:"11", dec:"12",
};

export function parseDate(raw: string, defaultYear?: number): string | null {
  const s = raw.trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

  const dmy = s.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (dmy) {
    const m = MONTH_MAP[dmy[2].toLowerCase().slice(0, 3)];
    if (m) return `${dmy[3]}-${m}-${dmy[1].padStart(2, "0")}`;
  }
  const slashDmy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (slashDmy) return `${slashDmy[3]}-${slashDmy[2].padStart(2, "0")}-${slashDmy[1].padStart(2, "0")}`;
  const slashYmd = s.match(/^(\d{4})\/(\d{2})\/(\d{2})$/);
  if (slashYmd) return `${slashYmd[1]}-${slashYmd[2]}-${slashYmd[3]}`;
  const mdy = s.match(/^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/);
  if (mdy) {
    const m = MONTH_MAP[mdy[1].toLowerCase().slice(0, 3)];
    if (m) return `${mdy[3]}-${m}-${mdy[2].padStart(2, "0")}`;
  }
  // "Fri, 01 Jan" — the Accounting Master 2027 layout omits the year. The
  // workbook covers exactly one year, so the year comes from context
  // (defaults to the current calendar year).
  const weekdayDmy = s.match(/^[A-Za-z]+,?\s+(\d{1,2})\s+([A-Za-z]+)$/);
  if (weekdayDmy) {
    const m = MONTH_MAP[weekdayDmy[2].toLowerCase().slice(0, 3)];
    if (m) {
      const year = defaultYear ?? new Date().getFullYear();
      return `${year}-${m}-${weekdayDmy[1].padStart(2, "0")}`;
    }
  }
  return null;
}

export type ParsedDailyEntryRow = {
  entryDate: string;
  /** Sheet values keyed by their db column name (date excluded). */
  values: Record<string, number>;
  notes: string | null;
};

export type ParseDailyEntriesTab =
  | { error: string }
  | {
      layout: SheetLayout;
      headers: string[];
      rows: ParsedDailyEntryRow[];
      skippedEmpty: number;
      errors: string[];
    };

/**
 * Single parser for the daily-entries tab, shared by the accounting import
 * (`importLocationFromSheet`), the CSV upload route and the Daily P&L sheet
 * mirror (`/api/reports/daily-profit/sync`). Understands both layouts:
 * the "Accounting Master 2027" sheets (human labels) and the legacy 2026
 * snake_case sheets.
 */
export function parseDailyEntriesTab(
  rows: string[][],
  opts?: { year?: number },
): ParseDailyEntriesTab {
  if (rows.length < 2) return { error: "Sheet has no data rows" };

  const headerRowIndex = rows.slice(0, 5).findIndex(
    (row) => row.some((cell) => (cell ?? "").trim().toLowerCase() === "date"),
  );
  if (headerRowIndex === -1) return { error: "Header row with 'date' not found in first 5 rows" };

  const headers = rows[headerRowIndex].map((h) => (h ?? "").trim());
  const headersLower = headers.map((h) => h.toLowerCase());
  const layout = detectSheetLayout(headersLower);
  if (!layout) return { error: "Unrecognised sheet layout — headers match neither the 2027 master nor the 2026 sheets" };

  const notesIdx = headersLower.indexOf("notes");

  const errors: string[] = [];
  const parsed: ParsedDailyEntryRow[] = [];
  let skippedEmpty = 0;

  for (let i = headerRowIndex + 1; i < rows.length; i++) {
    const cells = rows[i] ?? [];
    const rawDate = String(cells[headersLower.indexOf("date")] ?? "").trim();
    if (!rawDate || rawDate === "YYYY-MM-DD") { skippedEmpty++; continue; }
    const entryDate = parseDate(rawDate, opts?.year);
    if (!entryDate) { errors.push(`Row ${i + 1}: unrecognised date "${rawDate}"`); continue; }

    const values: Record<string, number> = {};
    for (const col of layout.columns) {
      values[col.db] = parseNumeric(String(cells[headersLower.indexOf(col.sheet.toLowerCase())] ?? ""));
    }
    const notes = notesIdx >= 0 ? String(cells[notesIdx] ?? "").trim() || null : null;

    // A row that is entirely zero (notes alone don't count) carries no data.
    const meaningful = layout.columns.some((col) => Number(values[col.db] ?? 0) !== 0);
    if (!meaningful) { skippedEmpty++; continue; }

    parsed.push({ entryDate, values, notes });
  }

  return { layout, headers, rows: parsed, skippedEmpty, errors };
}

export type ImportLocationResult = {
  location_id: string;
  location_name: string;
  inserted: number;
  skipped_existing: number;
  skipped_empty: number;
  skipped_future: number;
  errors: string[];
  batch_id: string | null;
  error?: string;
  // populated in preview mode only
  would_insert?: number;
  date_from?: string;
  date_to?: string;
};

export async function importLocationFromSheet(
  locationId: string,
  userId: string | null,
  accessToken: string,
  supabase: SupabaseClient,
  preview = false,
): Promise<ImportLocationResult> {
  const { data: loc, error: locErr } = await supabase
    .from("locations")
    .select("id, name, google_sheet_id")
    .eq("id", locationId)
    .eq("organization_id", DEFAULT_ORG_ID)
    .single();

  if (locErr || !loc) return { location_id: locationId, location_name: "", inserted: 0, skipped_existing: 0, skipped_empty: 0, skipped_future: 0, errors: [], batch_id: null, error: "Location not found" };
  if (!loc.google_sheet_id) return { location_id: locationId, location_name: loc.name as string, inserted: 0, skipped_existing: 0, skipped_empty: 0, skipped_future: 0, errors: [], batch_id: null, error: "No Sheet ID configured" };

  // The 2027 masters name their tab "Daily Entries"; 2026 sheets use
  // "DAILY_ENTRIES". Try both, most specific first.
  const tabs = ["DAILY_ENTRIES", "Daily Entries"];
  let sheetData: { values?: string[][] } | null = null;
  let lastStatus = 0;
  for (const tab of tabs) {
    const sheetUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(loc.google_sheet_id as string)}/values/${encodeURIComponent(tab)}`;
    const sheetRes = await fetch(sheetUrl, { headers: { Authorization: `Bearer ${accessToken}` } });
    lastStatus = sheetRes.status;
    if (sheetRes.ok) { sheetData = await sheetRes.json(); break; }
    if (sheetRes.status !== 404 && sheetRes.status !== 400) {
      const msg = sheetRes.status === 403 || sheetRes.status === 401
        ? "Cannot access spreadsheet — check permissions"
        : `Sheets API error ${sheetRes.status}`;
      return { location_id: locationId, location_name: loc.name as string, inserted: 0, skipped_existing: 0, skipped_empty: 0, skipped_future: 0, errors: [], batch_id: null, error: msg };
    }
  }
  if (!sheetData) {
    return { location_id: locationId, location_name: loc.name as string, inserted: 0, skipped_existing: 0, skipped_empty: 0, skipped_future: 0, errors: [], batch_id: null, error: "Tab 'DAILY_ENTRIES' / 'Daily Entries' not found" + (lastStatus ? ` (last status ${lastStatus})` : "") };
  }

  const tab = parseDailyEntriesTab(sheetData.values ?? []);
  if ("error" in tab) {
    return { location_id: locationId, location_name: loc.name as string, inserted: 0, skipped_existing: 0, skipped_empty: 0, skipped_future: 0, errors: [], batch_id: null, error: tab.error };
  }

  const missing = requiredHeadersFor(tab.layout)
    .map((h) => h.toLowerCase())
    .filter((h) => !tab.headers.map((x) => x.toLowerCase()).includes(h));
  if (missing.length > 0) return { location_id: locationId, location_name: loc.name as string, inserted: 0, skipped_existing: 0, skipped_empty: 0, skipped_future: 0, errors: [], batch_id: null, error: `Missing columns: ${missing.join(", ")}` };

  const errors = tab.errors;
  const skippedEmpty = tab.skippedEmpty;
  // Loyverse owns the sales/payment/vat columns when write-back is on — the
  // sheet draft must not overwrite them (see LOYVERSE_OWNED_FIELDS above).
  const importColumns = isWriteBackEnabled() ? sheetOwnedColumns(tab.layout) : tab.layout.columns;
  type ParsedRow = { dateVal: string; row: Record<string, unknown> };
  const parsed: ParsedRow[] = tab.rows.map(({ entryDate, values, notes }) => {
    const row: Record<string, unknown> = {
      organization_id: DEFAULT_ORG_ID,
      location_id: locationId,
      entry_date: entryDate,
      updated_by: userId,
      created_by: userId,
      updated_at: new Date().toISOString(),
      notes,
    };
    for (const col of importColumns) {
      row[col.db] = values[col.db];
    }
    return { dateVal: entryDate, row };
  });

  if (parsed.length === 0) return { location_id: locationId, location_name: loc.name as string, inserted: 0, skipped_existing: 0, skipped_empty: skippedEmpty, skipped_future: 0, errors, batch_id: null };

  // Skip today and future dates — today's shift isn't done / data not entered yet
  const today = new Date().toISOString().split("T")[0];
  const pastOrToday = parsed.filter((p) => p.dateVal < today);
  const skippedFuture = parsed.length - pastOrToday.length;

  // Get all unique dates from parsed rows
  const parsedDates = Array.from(new Set(pastOrToday.map((p) => p.dateVal)));

  // Fetch existing entries for these dates to compare values
  const dbColumns = importColumns.map((c) => c.db).join(", ");
  const { data: existingEntries } = await supabase
    .from("daily_entries")
    .select("entry_date, " + dbColumns + ", notes")
    .eq("location_id", locationId)
    .in("entry_date", parsedDates);

  type ExistingEntry = {
    entry_date: string;
    notes: string | null;
  } & Record<string, number | null>;

  const entries = (existingEntries ?? []) as unknown as ExistingEntry[];
  const existingMap = new Map(
    entries.map((e) => [e.entry_date, e])
  );

  // Filter: keep only new rows or rows where values differ from existing
  const toUpsert = pastOrToday.filter((p) => {
    const existing = existingMap.get(p.dateVal);
    if (!existing) return true; // new date

    // Compare all importable columns
    for (const col of importColumns) {
      const sheetVal = Number(p.row[col.db] ?? 0);
      const dbVal = Number(existing[col.db] ?? 0);
      if (sheetVal !== dbVal) return true; // value changed
    }
    // Compare notes
    const sheetNotes = p.row.notes as string | null;
    const dbNotes = existing.notes as string | null;
    if (sheetNotes !== dbNotes) return true;

    return false; // unchanged — skip
  });

  const skippedExisting = pastOrToday.length - toUpsert.length;

  if (toUpsert.length === 0) return { location_id: locationId, location_name: loc.name as string, inserted: 0, skipped_existing: skippedExisting, skipped_empty: skippedEmpty, skipped_future: skippedFuture, errors, batch_id: null };

  // Preview mode — return what would be imported without writing
  if (preview) {
    const dates = toUpsert.map((p) => p.dateVal).sort();
    return { location_id: locationId, location_name: loc.name as string, inserted: 0, skipped_existing: skippedExisting, skipped_empty: skippedEmpty, skipped_future: skippedFuture, errors, batch_id: null, would_insert: toUpsert.length, date_from: dates[0], date_to: dates[dates.length - 1] };
  }

  const { data: inserted, error: insertErr } = await supabase
    .from("daily_entries")
    .upsert(toUpsert.map((p) => p.row), { onConflict: "location_id,entry_date" })
    .select("id");

  if (insertErr) return { location_id: locationId, location_name: loc.name as string, inserted: 0, skipped_existing: skippedExisting, skipped_empty: skippedEmpty, skipped_future: skippedFuture, errors, batch_id: null, error: insertErr.message };

  // The sheet import may have created rows for dates older than the daily
  // write-back window (J and J-1) — replay the write-back for the affected
  // dates so the snapshot sales land immediately (Loyverse stays source of
  // truth). Non-fatal: the daily pipeline re-heals J/J-1 anyway.
  if (isWriteBackEnabled()) {
    try {
      const replayDates = Array.from(new Set(toUpsert.map((p) => p.dateVal)));
      await writeBackForDates(replayDates, { dryRun: false });
    } catch {
      // best-effort — never fail the import because of the replay
    }
  }

  const entryIds = (inserted ?? []).map((r) => r.id as string);

  const { data: batch } = await supabase
    .from("sheet_import_batches")
    .insert({ organization_id: DEFAULT_ORG_ID, location_id: locationId, imported_by: userId, row_count: entryIds.length, entry_ids: entryIds })
    .select("id")
    .single();

  await writeAuditLog({
    userId,
    action: "accounting.sheets.import",
    moduleKey: "accounting",
    entityType: "daily_entry",
    entityId: locationId,
    payload: { location_id: locationId, location_name: loc.name, row_count: entryIds.length, batch_id: batch?.id ?? null },
  });

  return { location_id: locationId, location_name: loc.name as string, inserted: entryIds.length, skipped_existing: skippedExisting, skipped_empty: skippedEmpty, skipped_future: skippedFuture, errors, batch_id: batch?.id ?? null };
}
