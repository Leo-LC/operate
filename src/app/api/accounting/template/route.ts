import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { hasModuleAccess } from "@/core/permissions/guards";
import { getUserPermissionsFromSession } from "@/core/permissions/server";
import { LAYOUT_2027 } from "@/app/api/accounting/import/columns";

// Template matching the "Accounting Master 2027" sheet layout. Only the input
// columns are emitted — the sheet's computed columns (totals, variances) are
// derived and never imported.
const TEMPLATE_HEADERS = ["Date", ...LAYOUT_2027.columns.map((c) => c.sheet), "Notes"];

export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const perms = await getUserPermissionsFromSession(session);
  if (!hasModuleAccess(perms, "accounting"))
    return Response.json({ error: "Forbidden" }, { status: 403 });

  const { searchParams } = new URL(request.url);
  const locationName = searchParams.get("location_name") ?? "Your Location Name";
  const monthParam = searchParams.get("month");

  // Determine year/month — default to current month if not supplied
  let year: number;
  let month: number;
  if (monthParam && /^\d{4}-\d{2}$/.test(monthParam)) {
    [year, month] = monthParam.split("-").map(Number) as [number, number];
  } else {
    const now = new Date();
    year = now.getFullYear();
    month = now.getMonth() + 1;
  }

  const monthStr = `${year}-${String(month).padStart(2, "0")}`;
  const daysInMonth = new Date(year, month, 0).getDate();

  const headerRow = TEMPLATE_HEADERS.join(",");

  // One row per calendar day, date pre-filled, all other cells empty
  const dataRows = Array.from({ length: daysInMonth }, (_, i) => {
    const day = String(i + 1).padStart(2, "0");
    const date = `${year}-${String(month).padStart(2, "0")}-${day}`;
    return [date, ...Array(TEMPLATE_HEADERS.length - 1).fill("")].join(",");
  });

  const csv = [
    `# Accounting template (Accounting Master 2027 layout): ${locationName} — ${monthStr}`,
    `# Fill in values and import via the accounting module.`,
    `# Computed sheet columns (totals, variances) are ignored on import.`,
    headerRow,
    ...dataRows,
  ].join("\n");

  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="accounting-${monthStr}.csv"`,
    },
  });
}
