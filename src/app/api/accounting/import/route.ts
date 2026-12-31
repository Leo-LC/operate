import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import { writeAuditLog } from "@/modules/admin/lib/audit";
import { hasModuleAccess } from "@/core/permissions/guards";
import { getUserPermissionsFromSession } from "@/core/permissions/server";
import { DEFAULT_ORG_ID } from "@/lib/constants";
import { parseDailyEntriesTab } from "@/app/api/accounting/import-sheets/lib";
import { AUTO_FILLABLE_FIELDS, isWriteBackEnabled } from "@/modules/loyverse/lib/write-back";

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') { current += '"'; i++; }
      else if (ch === '"') { inQuotes = false; }
      else { current += ch; }
    } else {
      if (ch === '"') { inQuotes = true; }
      else if (ch === ",") { cells.push(current); current = ""; }
      else { current += ch; }
    }
  }
  cells.push(current);
  return cells;
}

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const perms = await getUserPermissionsFromSession(session);
  if (!hasModuleAccess(perms, "accounting"))
    return Response.json({ error: "Forbidden" }, { status: 403 });

  let formData: FormData;
  try { formData = await request.formData(); }
  catch { return Response.json({ error: "Invalid form data" }, { status: 400 }); }

  const file       = formData.get("file");
  const locationId = formData.get("location_id");

  if (!file || typeof file === "string")
    return Response.json({ error: "No file uploaded" }, { status: 400 });
  if (!locationId || typeof locationId !== "string")
    return Response.json({ error: "location_id is required" }, { status: 400 });

  const supabase = getSupabaseServerClient();

  // Verify the location belongs to the org
  const { data: loc, error: locErr } = await supabase
    .from("locations")
    .select("id, name")
    .eq("id", locationId)
    .eq("organization_id", DEFAULT_ORG_ID)
    .single();

  if (locErr || !loc)
    return Response.json({ error: "Location not found" }, { status: 400 });

  const text = await (file as File).text();

  // Strip comment lines (lines starting with #) before parsing
  const rawLines = text
    .split(/\r?\n/)
    .filter((l) => l.trim() && !l.trim().startsWith("#"));

  if (rawLines.length < 2)
    return Response.json({ error: "CSV must have a header row and at least one data row" }, { status: 400 });

  // Same parser as the Sheets import: layout detection (2027 master / 2026
  // legacy), multi-format dates, numeric coercion, empty-row skip.
  const tab = parseDailyEntriesTab(rawLines.map(parseCsvLine));
  if ("error" in tab)
    return Response.json({ error: tab.error }, { status: 400 });

  // Loyverse owns the sales/payment/vat columns when write-back is on —
  // same contract as the Sheets import.
  const importColumns = isWriteBackEnabled()
    ? tab.layout.columns.filter((c) => !AUTO_FILLABLE_FIELDS.includes(c.db as never))
    : tab.layout.columns;

  const errors = tab.errors;
  const toUpsert: object[] = tab.rows.map(({ entryDate, values, notes }) => {
    const row: Record<string, unknown> = {
      organization_id: DEFAULT_ORG_ID,
      location_id:     locationId,
      entry_date:      entryDate,
      updated_by:      session.user.userId ?? null,
      created_by:      session.user.userId ?? null,
      updated_at:      new Date().toISOString(),
      notes,
    };
    for (const col of importColumns) {
      row[col.db] = values[col.db];
    }
    return row;
  });

  if (errors.length > 0 && toUpsert.length === 0)
    return Response.json({ error: "All rows failed validation", errors }, { status: 422 });

  let inserted = 0;
  if (toUpsert.length > 0) {
    const { data: upserted, error: upsertErr } = await supabase
      .from("daily_entries")
      .upsert(toUpsert, { onConflict: "location_id,entry_date" })
      .select("id");

    if (upsertErr)
      return Response.json({ error: upsertErr.message }, { status: 500 });

    inserted = upserted?.length ?? 0;

    await writeAuditLog({
      userId:     session.user.userId ?? null,
      action:     "accounting.import.bulk",
      moduleKey:  "accounting",
      entityType: "daily_entry",
      entityId:   locationId,
      payload:    { location_id: locationId, location_name: loc.name, row_count: inserted },
    });
  }

  return Response.json({ inserted, errors });
}
