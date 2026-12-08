import { NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import { requireLoyverseAccess } from "@/modules/loyverse/lib/guard";

// Détail d'un ticket : en-tête (loyverse_receipts) + lignes (loyverse_receipt_items).
// Lecture pure de la base — rien ne re-fetch Loyverse ici, tout est déjà stocké
// par la sync (receipts-store.ts).

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function bad(message: string): Response {
  return NextResponse.json({ error: message }, { status: 400 });
}

export async function GET(request: Request) {
  const guard = await requireLoyverseAccess();
  if (!guard.ok) return guard.response;

  const url = new URL(request.url);
  const accountKey = url.searchParams.get("account_key") ?? "";
  const storeId = url.searchParams.get("store_id") ?? "";
  const date = url.searchParams.get("date") ?? "";
  const receiptNumber = url.searchParams.get("receipt_number") ?? "";
  if (!accountKey || !storeId || !DATE_RE.test(date) || !receiptNumber) {
    return bad("account_key, store_id, date (YYYY-MM-DD) et receipt_number requis");
  }

  const supabase = getSupabaseServerClient();
  try {
    const { data: header, error: headerErr } = await supabase
      .from("loyverse_receipts")
      .select("account_key, store_id, location_id, date, receipt_number, time, type, total, payments, employee_id, receipt_date, cancelled_at, fetched_at")
      .eq("account_key", accountKey)
      .eq("store_id", storeId)
      .eq("date", date)
      .eq("receipt_number", receiptNumber)
      .maybeSingle();
    if (headerErr) throw headerErr;

    // Un ticket hors du périmètre de locations de l'utilisateur = introuvable.
    if (
      !header ||
      (guard.allowedLocationIds !== null &&
        (!header.location_id || !guard.allowedLocationIds.includes(header.location_id as string)))
    ) {
      return NextResponse.json({ error: "Ticket introuvable" }, { status: 404 });
    }

    const { data: lines, error: linesErr } = await supabase
      .from("loyverse_receipt_items")
      .select("line_index, item_id, item_name, variant_name, quantity, unit_price, total_money")
      .eq("account_key", accountKey)
      .eq("store_id", storeId)
      .eq("date", date)
      .eq("receipt_number", receiptNumber)
      .order("line_index", { ascending: true });
    if (linesErr) throw linesErr;

    return NextResponse.json({ receipt: { ...header, lines: lines ?? [] } });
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
