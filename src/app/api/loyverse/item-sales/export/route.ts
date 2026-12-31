import { NextResponse } from "next/server";
import { errorMessage } from "@/lib/utils";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import { requireLoyverseAccess } from "@/modules/loyverse/lib/guard";
import {
  flattenSalesRows,
  normalizeName,
  searchMatch,
  dayCountInclusive,
  NO_LOCATION_KEY,
  type RawSalesRow,
} from "@/modules/loyverse/lib/item-analysis";

const MAX_SPAN_DAYS = 400;

function isValidDate(v: string | null): v is string {
  return !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);
}

/** Même échappement CSV que les autres exports du app (accounting, documents). */
function esc(v: string | number | null | undefined): string {
  if (v == null) return "";
  const s = String(v);
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * GET /api/loyverse/item-sales/export?from=YYYY-MM-DD&to=YYYY-MM-DD
 *                       &shops=id1,id2&q=...&cats=a|b&items=Nom1|Nom2
 * Export CSV "long" (pivot-ready) : une ligne par jour × shop × produit,
 * quantités et CA signés (REFUND négatif). Excel ouvre nativement le CSV
 * UTF-8 avec BOM.
 */
export async function GET(request: Request) {
  const guard = await requireLoyverseAccess();
  if (!guard.ok) return guard.response;

  const url = new URL(request.url);
  const fromParam = url.searchParams.get("from");
  const toParam = url.searchParams.get("to");
  if (!isValidDate(fromParam) || !isValidDate(toParam)) {
    return NextResponse.json({ error: "from and to (YYYY-MM-DD) are required" }, { status: 400 });
  }
  const from = fromParam!;
  const to = toParam!;
  if (from > to) {
    return NextResponse.json({ error: "from must be <= to" }, { status: 400 });
  }
  if (dayCountInclusive(from, to) > MAX_SPAN_DAYS) {
    return NextResponse.json({ error: `range is limited to ${MAX_SPAN_DAYS} days` }, { status: 400 });
  }

  // Filtre shop : intersection entre la demande et le périmètre autorisé
  // (même sémantique que GET /api/loyverse/item-sales).
  const requestedShops = (url.searchParams.get("shops") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  let locationFilter: string[] | null = null;
  if (guard.allowedLocationIds !== null) {
    if (guard.allowedLocationIds.length === 0) locationFilter = [];
    else locationFilter = guard.allowedLocationIds;
  }
  if (requestedShops.length > 0) {
    if (locationFilter !== null) {
      const allowed = new Set(locationFilter);
      locationFilter = requestedShops.filter((id) => allowed.has(id));
      if (locationFilter.length === 0) locationFilter = [];
    } else {
      locationFilter = requestedShops;
    }
  }

  // Filtres articles optionnels : recherche texte + catégories (| séparés).
  const q = url.searchParams.get("q") ?? "";
  const cats = (url.searchParams.get("cats") ?? "").split("|").map((s) => s.trim()).filter(Boolean);
  const catsSet = cats.length > 0 ? new Set(cats) : null;
  // Sélection explicite d'articles (| séparés, match sur nom normalisé).
  const requestedItems = (url.searchParams.get("items") ?? "")
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean);
  const itemsSet = requestedItems.length > 0 ? new Set(requestedItems.map((n) => normalizeName(n))) : null;

  const supabase = getSupabaseServerClient();

  try {
    let query = supabase
      .from("loyverse_daily_sales")
      .select("location_id, date, sales_by_item")
      .gte("date", from)
      .lte("date", to)
      .order("date", { ascending: true })
      .limit(5000);

    if (locationFilter !== null) {
      if (locationFilter.length === 0) {
        const empty = ["Date,Shop,Product,Category,Quantity,Revenue (THB)"].join("\n");
        return csvResponse(empty, from, to);
      }
      query = query.in("location_id", locationFilter);
    }

    const [{ data: rows, error }, { data: locations, error: locError }] = await Promise.all([
      query,
      supabase.from("locations").select("id, name"),
    ]);
    if (error) throw error;
    if (locError) throw locError;

    const locationMap: Record<string, string> = {};
    for (const l of locations ?? []) locationMap[(l as { id: string }).id] = (l as { id: string; name: string }).name;

    const flat = flattenSalesRows((rows ?? []) as unknown as RawSalesRow[]).filter((r) => {
      if (itemsSet && !itemsSet.has(normalizeName(r.item_name))) return false;
      if (catsSet && !catsSet.has(r.category_name ?? NO_LOCATION_KEY)) return false;
      if (q && !searchMatch(q, r.item_name)) return false;
      return true;
    });

    const lines = flat.map((r) =>
      [
        r.date,
        esc(r.location_id ? locationMap[r.location_id] ?? r.location_id : "Sans shop"),
        esc(r.item_name),
        esc(r.category_name ?? ""),
        r.quantity,
        r.total_money,
      ].join(","),
    );
    const csv = ["Date,Shop,Product,Category,Quantity,Revenue (THB)", ...lines].join("\n");
    return csvResponse(csv, from, to);
  } catch (err) {
    const message = errorMessage(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

function csvResponse(body: string, from: string, to: string): Response {
  // BOM UTF-8 : Excel (notamment FR, séparateur ,) détecte l'encodage.
  return new Response(`\ufeff${body}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="sales-${from}_${to}.csv"`,
    },
  });
}
