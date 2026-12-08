import { NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import { requireLoyverseAccess } from "@/modules/loyverse/lib/guard";
import { bangkokToday } from "@/lib/dates";

// Tickets (en-têtes + paiements) d'une journée, lus depuis loyverse_receipts
// (rempli par loyverse-sync). Sert au rapprochement tickets vs paiements du shift.

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(request: Request) {
  const guard = await requireLoyverseAccess();
  if (!guard.ok) return guard.response;

  const url = new URL(request.url);
  const dateParam = url.searchParams.get("date");
  const date = dateParam && DATE_RE.test(dateParam) ? dateParam : bangkokToday();
  // `stores` = store_ids Loyverse (séparés par virgels) — le sélecteur de shop
  // du module regroupe par location mais filtre sur ses store_ids.
  const storesParam = url.searchParams.get("stores") ?? "";
  const storeIds = storesParam.split(",").map((s) => s.trim()).filter(Boolean);

  const supabase = getSupabaseServerClient();
  try {
    // Pas de location_id autorisée → rien à voir.
    if (guard.allowedLocationIds !== null && guard.allowedLocationIds.length === 0) {
      return NextResponse.json({ date, receipts: [] });
    }

    let q = supabase
      .from("loyverse_receipts")
      .select("receipt_number, time, type, total, payments, store_id, location_id, account_key, date, fetched_at")
      .eq("date", date)
      .order("time", { ascending: true })
      .order("receipt_number", { ascending: true });

    if (guard.allowedLocationIds !== null) q = q.in("location_id", guard.allowedLocationIds);
    if (storeIds.length > 0) q = q.in("store_id", storeIds);

    const { data, error } = await q;
    if (error) throw error;

    return NextResponse.json({ date, receipts: data ?? [] });
  } catch (err) {
    // Supabase errors are plain objects ({ message, code, … }), not Error.
    const message =
      err instanceof Error
        ? err.message
        : typeof err === "object" && err && "message" in err
          ? String((err as { message: unknown }).message)
          : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
