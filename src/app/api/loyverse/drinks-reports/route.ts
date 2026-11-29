import { NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import { requireLoyverseOwner } from "@/modules/loyverse/lib/guard";

// Historique "Entrées & Drinks" — feature owner-only, comme le bouton du
// dashboard qui la pilote. Lecture et écriture via requireLoyverseOwner.
// Une génération = un instantané immuable : chaque POST insère un nouveau jeu
// de lignes (timestamp generated_at partagé par le batch), jamais d'upsert.

type ReportRow = {
  period_start: string;
  period_end: string;
  shop: string;
  entries: number;
  drinks: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  generated_at: string;
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET() {
  const guard = await requireLoyverseOwner();
  if (!guard.ok) return guard.response;

  const supabase = getSupabaseServerClient();
  try {
    const { data, error } = await supabase
      .from("loyverse_drinks_reports")
      .select("period_start, period_end, shop, entries, drinks, created_by, created_at, updated_at, generated_at")
      .order("generated_at", { ascending: false })
      .order("shop", { ascending: true })
      .limit(2000);
    if (error) throw error;
    return NextResponse.json({ reports: data ?? [] });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const guard = await requireLoyverseOwner();
  if (!guard.ok) return guard.response;

  try {
    const body = (await request.json()) as {
      period_start?: unknown;
      period_end?: unknown;
      rows?: unknown;
    };
    const periodStart = typeof body.period_start === "string" ? body.period_start : "";
    const periodEnd = typeof body.period_end === "string" ? body.period_end : "";
    if (!DATE_RE.test(periodStart) || !DATE_RE.test(periodEnd) || periodStart > periodEnd) {
      return NextResponse.json({ error: "Invalid period" }, { status: 400 });
    }
    if (!Array.isArray(body.rows) || body.rows.length === 0 || body.rows.length > 50) {
      return NextResponse.json({ error: "Invalid rows" }, { status: 400 });
    }

    const generatedAt = new Date().toISOString();
    const rowsToInsert = [];
    for (const raw of body.rows) {
      const row = raw as { shop?: unknown; entries?: unknown; drinks?: unknown };
      const shop = typeof row.shop === "string" ? row.shop.trim() : "";
      const entries = Number(row.entries);
      const drinks = Number(row.drinks);
      if (!shop || shop.length > 80 || !Number.isFinite(entries) || !Number.isFinite(drinks) || entries < 0 || drinks < 0) {
        return NextResponse.json({ error: "Invalid row" }, { status: 400 });
      }
      rowsToInsert.push({
        period_start: periodStart,
        period_end: periodEnd,
        shop,
        entries: Math.round(entries),
        drinks: Math.round(drinks),
        created_by: guard.email,
        generated_at: generatedAt,
      });
    }

    const supabase = getSupabaseServerClient();
    // Insert immuable : jamais d'upsert, une génération ne modifie rien.
    const { error } = await supabase.from("loyverse_drinks_reports").insert(rowsToInsert);
    if (error) throw error;

    const { data, error: readError } = await supabase
      .from("loyverse_drinks_reports")
      .select("period_start, period_end, shop, entries, drinks, created_by, created_at, updated_at, generated_at")
      .eq("generated_at", generatedAt)
      .order("shop", { ascending: true });
    if (readError) throw readError;
    return NextResponse.json({ reports: (data ?? []) as ReportRow[] });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
