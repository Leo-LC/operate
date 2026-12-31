import { NextResponse } from "next/server";
import { errorMessage } from "@/lib/utils";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import { requireLoyverseAccess } from "@/modules/loyverse/lib/guard";
import { bangkokOffsetDate } from "@/lib/dates";

export async function GET(request: Request) {
  const guard = await requireLoyverseAccess();
  if (!guard.ok) return guard.response;

  const url = new URL(request.url);
  const dateParam = url.searchParams.get("date");
  const fromParam = url.searchParams.get("from");
  const toParam = url.searchParams.get("to");
  const daysParam = url.searchParams.get("days");
  const isValidDate = (v: string | null): boolean => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);

  let from: string;
  let to: string;
  if (isValidDate(fromParam) && isValidDate(toParam)) {
    from = fromParam!;
    to = toParam!;
  } else if (isValidDate(dateParam) && daysParam) {
    const days = Math.min(30, Math.max(1, Number(daysParam)));
    const end = new Date(dateParam! + "T00:00:00Z");
    const start = new Date(end);
    start.setUTCDate(end.getUTCDate() - (days - 1));
    from = start.toISOString().slice(0, 10);
    to = dateParam!;
  } else if (isValidDate(dateParam)) {
    from = dateParam!;
    to = dateParam!;
  } else {
    const d = bangkokOffsetDate(-1);
    from = d;
    to = d;
  }

  const supabase = getSupabaseServerClient();

  try {
    // Colonnes réduites aux champs consommés plus bas — `select("*")` tirait
    // aussi created_at/prices_by_item (le JSONB le plus large de la table) à
    // chaque ouverture de l'onglet ventes.
    let query = supabase
      .from("loyverse_daily_sales")
      .select("id, account_key, store_id, location_id, date, sales_by_category, sales_by_item, receipt_count, fetched_at, updated_at")
      .gte("date", from)
      .lte("date", to)
      .order("date", { ascending: false })
      .order("store_id", { ascending: true })
      .limit(1000);

    if (guard.allowedLocationIds !== null) {
      if (guard.allowedLocationIds.length === 0) {
        return NextResponse.json({ from, to, rows: [] });
      }
      query = query.in("location_id", guard.allowedLocationIds);
    }

    const { data, error } = await query;
    if (error) throw error;

    const rows = (data ?? []).map((r) => ({
      id: r.id,
      account_key: r.account_key,
      store_id: r.store_id,
      location_id: r.location_id,
      date: r.date,
      sales_by_category: r.sales_by_category ?? [],
      sales_by_item: r.sales_by_item ?? [],
      receipt_count: r.receipt_count ?? 0,
      fetched_at: r.fetched_at,
      updated_at: r.updated_at,
    }));

    const singleDate = from === to ? from : undefined;
    return NextResponse.json({ from, to, date: singleDate ?? to, rows });
  } catch (err) {
    const message = errorMessage(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
