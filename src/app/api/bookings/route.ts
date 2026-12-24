import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import { hasModuleAccess, isOperationalAdmin } from "@/core/permissions/guards";
import { getUserPermissionsFromSession, getAllowedLocationIds } from "@/core/permissions/server";
import { DEFAULT_ORG_ID } from "@/lib/constants";
import { shopCodeFromSlug } from "@/lib/shops";
import { writeAuditLog } from "@/modules/admin/lib/audit";
import { bangkokInstant, timeToMinutes } from "@/modules/bookings/lib/time";
import { validateNativeBooking, NATIVE_DURATION_MIN } from "@/modules/bookings/lib/validation";
import { capacityAdvisory, type CapacitySource } from "@/modules/bookings/lib/capacity";
import { generateBookingReference } from "@/modules/bookings/lib/reference";
import { instantToBangkok } from "@/modules/bookings/lib/time";

/**
 * Bookings API (V4).
 * GET  ?from=&to=[&location_id=&status=&q=] → { bookings }
 * POST create a native booking (owner/admin only) → { booking, advisory }
 *
 * V4 rules: fixed 30-minute visits, starts 09:00–20:30 Bangkok, channels
 * messenger/instagram/email/phone/other, explicit marketing consent only,
 * indicative capacity advisory (peak simultaneous guests) — never a block.
 */
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const perms = await getUserPermissionsFromSession(session);
  if (!hasModuleAccess(perms, "bookings")) return Response.json({ error: "Forbidden" }, { status: 403 });

  const { searchParams } = new URL(request.url);
  const from = searchParams.get("from");
  const to = searchParams.get("to");
  const locationId = searchParams.get("location_id");
  const status = searchParams.get("status");
  const q = searchParams.get("q")?.trim();
  if (!from || !to || !/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) {
    return Response.json({ error: "from, to (YYYY-MM-DD, from<=to) are required" }, { status: 400 });
  }
  const spanDays = Math.round((new Date(to).getTime() - new Date(from).getTime()) / 86400000);
  if (spanDays > 62) return Response.json({ error: "Range too large (max 62 days)" }, { status: 400 });
  if (status && status !== "confirmed" && status !== "cancelled") {
    return Response.json({ error: "status must be confirmed|cancelled" }, { status: 400 });
  }

  const allowed = await getAllowedLocationIds(
    session.user.userId,
    session.user.role === "owner" || session.user.role === "admin",
  );
  if (allowed !== null && allowed.length === 0) return Response.json({ bookings: [] });
  if (locationId && allowed !== null && !allowed.includes(locationId)) {
    return Response.json({ error: "Forbidden for this location" }, { status: 403 });
  }

  const supabase = getSupabaseServerClient();
  const fromIso = new Date(`${from}T00:00:00+07:00`).toISOString();
  const toIso = new Date(`${to}T23:59:59.999+07:00`).toISOString();

  let query = supabase
    .from("bookings")
    .select(
      "id, reference, location_id, customer_id, guest_name, guest_email, party_size, starts_at, ends_at, " +
        "duration_minutes, channel, capture_source, origin, status, cancelled_at, notes, created_at, version",
    )
    .eq("organization_id", DEFAULT_ORG_ID)
    .gte("starts_at", fromIso)
    .lte("starts_at", toIso)
    .order("starts_at", { ascending: true });
  if (locationId) query = query.eq("location_id", locationId);
  if (status) query = query.eq("status", status);
  if (q) {
    const safe = q.replace(/[(),%_\\]/g, " ").trim();
    if (safe) query = query.or(`guest_name.ilike.%${safe}%,guest_email.ilike.%${safe}%,reference.ilike.%${safe}%`);
  }

  const { data, error } = await query;
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ bookings: (data ?? []) as unknown as BookingRow[] });
}

interface CreateBookingBody {
  location_id: string;
  date: string;
  start_time: string;
  party_size?: number;
  guest_name: string;
  guest_email?: string | null;
  channel?: string;
  notes?: string | null;
  /** Explicit marketing consent — unchecked by default, only recorded when true. */
  marketing_opt_in?: boolean;
  /** Client-generated UUID for idempotent double-click/retry protection. */
  id?: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Shape returned by the selects above (untyped Supabase client → cast). */
interface BookingRow {
  id: string;
  reference: string | null;
  location_id: string;
  customer_id: string | null;
  guest_name: string;
  guest_email: string | null;
  party_size: number;
  starts_at: string;
  ends_at: string;
  duration_minutes: number;
  channel: string;
  capture_source: string;
  origin: string;
  status: string;
  cancelled_at: string | null;
  notes: string | null;
  created_at: string;
  version: number;
}

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!isOperationalAdmin(session.user.role)) {
    return Response.json({ error: "Owners/admins only" }, { status: 403 });
  }
  const perms = await getUserPermissionsFromSession(session);
  if (!hasModuleAccess(perms, "bookings", true)) return Response.json({ error: "Forbidden" }, { status: 403 });

  let body: CreateBookingBody;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  // Native bookings: fixed 30 minutes, window 09:00–20:30.
  const duration = NATIVE_DURATION_MIN;
  const guestEmail = body.guest_email?.trim() || null;
  const issues = validateNativeBooking({
    date: body.date ?? "",
    start_time: body.start_time ?? "",
    party_size: body.party_size ?? 2,
    guest_name: body.guest_name ?? "",
    guest_email: guestEmail,
    channel: body.channel ?? "other",
    duration_minutes: duration,
    origin: "operate",
  });
  if (!body.location_id) issues.push({ field: "location_id", message: "location_id is required" });
  if (issues.length > 0) {
    return Response.json({ error: "Validation failed", details: issues }, { status: 422 });
  }

  const allowed = await getAllowedLocationIds(
    session.user.userId,
    session.user.role === "owner" || session.user.role === "admin",
  );
  if (allowed !== null && !allowed.includes(body.location_id)) {
    return Response.json({ error: "Forbidden for this location" }, { status: 403 });
  }

  const supabase = getSupabaseServerClient();
  const actorId = session.user.userId ?? null;
  const startMin = timeToMinutes(body.start_time)!;
  const startsAt = bangkokInstant(body.date, startMin);

  // Link the guest to the shared customer reference when an email exists.
  // No email → no customer row; the booking stays self-describing.
  let customerId: string | null = null;
  if (guestEmail) {
    const emailNorm = guestEmail.toLowerCase().slice(0, 320);
    const { data: existing } = await supabase
      .from("customers")
      .select("id")
      .eq("organization_id", DEFAULT_ORG_ID)
      .eq("email_norm", emailNorm)
      .limit(1);
    if (existing && existing.length > 0) {
      customerId = (existing[0] as unknown as { id: string }).id;
    } else {
      const { data: inserted, error: custErr } = await supabase
        .from("customers")
        .insert({
          organization_id: DEFAULT_ORG_ID,
          email: guestEmail,
          email_norm: emailNorm,
          display_name: body.guest_name.trim(),
          first_source: "booking",
          created_by: actorId,
        })
        .select("id")
        .single();
      if (custErr) return Response.json({ error: custErr.message }, { status: 500 });
      customerId = (inserted as unknown as { id: string }).id;
    }
  }

  // Marketing consent: explicit, positive, with provenance. Never inferred —
  // unchecked box records nothing, and unchecking never erases history.
  // (Select-then-insert: the live-consent unique index is partial, which
  // PostgREST upserts cannot target.)
  if (body.marketing_opt_in && customerId) {
    const { data: liveConsent } = await supabase
      .from("customer_consents")
      .select("id")
      .eq("customer_id", customerId)
      .eq("channel", "email_marketing")
      .eq("status", "granted")
      .limit(1);
    if (!liveConsent || liveConsent.length === 0) {
      const { error: consentErr } = await supabase
        .from("customer_consents")
        .insert({
          customer_id: customerId,
          channel: "email_marketing",
          status: "granted",
          evidence: { source: "booking_form", decided_by: actorId },
          decided_at: new Date().toISOString(),
        });
      if (consentErr) return Response.json({ error: consentErr.message }, { status: 500 });
    }
  }

  // Stable human reference, unique per table.
  const { data: locRow } = await supabase
    .from("locations")
    .select("slug")
    .eq("id", body.location_id)
    .single();
  const shopCode = locRow ? shopCodeFromSlug((locRow as unknown as { slug: string }).slug ?? "") : null;
  const reference = await generateBookingReference(supabase, shopCode, body.date);

  const { data: booking, error: insErr } = await supabase
    .from("bookings")
    .insert({
      ...(body.id && UUID_RE.test(body.id) ? { id: body.id } : {}),
      organization_id: DEFAULT_ORG_ID,
      location_id: body.location_id,
      customer_id: customerId,
      reference,
      guest_name: body.guest_name.trim(),
      guest_email: guestEmail,
      party_size: body.party_size ?? 2,
      starts_at: startsAt,
      duration_minutes: duration,
      channel: body.channel ?? "other",
      capture_source: "form",
      origin: "operate",
      status: "confirmed",
      notes: body.notes?.trim() || null,
      created_by: actorId,
      booking_date: body.date,
      ends_at: bangkokInstant(body.date, startMin + duration),
    })
    .select(
      "id, reference, location_id, customer_id, guest_name, guest_email, party_size, starts_at, ends_at, " +
        "duration_minutes, channel, capture_source, origin, status, cancelled_at, notes, created_at, version",
    )
    .single();
  if (insErr) {
    // Idempotency: a duplicate client-generated id means the booking already
    // exists (double-click/retry) — return it instead of failing.
    if (body.id && UUID_RE.test(body.id) && (insErr as { code?: string }).code === "23505") {
      const { data: existing } = await supabase
        .from("bookings")
        .select(
          "id, reference, location_id, customer_id, guest_name, guest_email, party_size, starts_at, ends_at, " +
            "duration_minutes, channel, capture_source, origin, status, cancelled_at, notes, created_at, version",
        )
        .eq("id", body.id)
        .single();
      if (existing) {
        return Response.json({ booking: existing as unknown as BookingRow, duplicate: true });
      }
    }
    return Response.json({ error: insErr.message }, { status: 500 });
  }
  const row = booking as unknown as BookingRow;

  // Indicative capacity advisory (peak simultaneous guests) — never a block.
  const { data: settings } = await supabase
    .from("location_bookings_settings")
    .select("capacity_warning")
    .eq("location_id", body.location_id)
    .single();
  const limit = settings
    ? ((settings as unknown as { capacity_warning: number | null }).capacity_warning ?? null)
    : null;
  const { data: sameDay } = await supabase
    .from("bookings")
    .select("starts_at, ends_at, duration_minutes, party_size, status")
    .eq("organization_id", DEFAULT_ORG_ID)
    .eq("location_id", body.location_id)
    .eq("booking_date", body.date);
  const sources: CapacitySource[] = ((sameDay ?? []) as unknown as Array<{
    starts_at: string;
    duration_minutes: number;
    party_size: number;
    status: string;
  }>).map((b) => ({
    startMin: instantToBangkok(b.starts_at).minutes,
    endMin: instantToBangkok(b.starts_at).minutes + b.duration_minutes,
    partySize: b.party_size,
    status: b.status,
  }));
  const advisory = capacityAdvisory(sources, startMin, startMin + duration, body.party_size ?? 2, limit);

  void writeAuditLog({
    userId: actorId,
    action: "bookings.create",
    moduleKey: "bookings",
    entityType: "booking",
    entityId: row.id,
    payload: {
      reference,
      location_id: body.location_id,
      starts_at: startsAt,
      party_size: body.party_size,
      has_email: !!guestEmail,
      marketing_opt_in: !!body.marketing_opt_in,
    },
  }).catch(() => {});

  return Response.json({ booking: row, advisory }, { status: 201 });
}
