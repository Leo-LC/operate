import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import { hasModuleAccess, isOperationalAdmin } from "@/core/permissions/guards";
import { getUserPermissionsFromSession, getAllowedLocationIds } from "@/core/permissions/server";
import { DEFAULT_ORG_ID } from "@/lib/constants";
import { writeAuditLog } from "@/modules/admin/lib/audit";
import { bangkokInstant, isPlausibleEmail, timeToMinutes } from "@/modules/bookings/lib/time";

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL_NORM_MAX = 320;

/** Derived columns written by the API (booking_date = Bangkok day, ends_at = start + duration). */
function deriveColumns(date: string, startMin: number, durationMinutes: number) {
  return {
    booking_date: date,
    ends_at: bangkokInstant(date, startMin + durationMinutes),
  };
}

/**
 * Bookings API.
 * GET  ?from=YYYY-MM-DD&to=YYYY-MM-DD[&location_id=&status=&q=] → { bookings }
 * POST create a booking (owner/admin only).
 *
 * Times arrive as Bangkok wall clock (`date` + `start_time`) and are stored as
 * absolute instants. Guests without an email are valid — no customer row is
 * created in that case.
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
  if (!from || !to || !DAY_RE.test(from) || !DAY_RE.test(to) || from > to) {    return Response.json({ error: "from, to (YYYY-MM-DD, from<=to) are required" }, { status: 400 });
  }
  const spanDays = Math.round((new Date(to).getTime() - new Date(from).getTime()) / 86400000);
  if (spanDays > 62) return Response.json({ error: "Range too large (max 62 days)" }, { status: 400 });
  if (status && status !== "confirmed" && status !== "cancelled") {
    return Response.json({ error: "status must be confirmed|cancelled" }, { status: 400 });
  }

  // Location scope: null = all allowed, [] = none, [...] = explicit list.
  const allowed = await getAllowedLocationIds(
    session.user.userId,
    session.user.role === "owner" || session.user.role === "admin",
  );
  if (allowed !== null && allowed.length === 0) return Response.json({ bookings: [] });
  if (locationId && allowed !== null && !allowed.includes(locationId)) {
    return Response.json({ error: "Forbidden for this location" }, { status: 403 });
  }

  const supabase = getSupabaseServerClient();
  // Inclusive day window expressed as Bangkok instants (UTC+7, no DST).
  const fromIso = new Date(`${from}T00:00:00+07:00`).toISOString();
  const toIso = new Date(`${to}T23:59:59.999+07:00`).toISOString();

  let query = supabase
    .from("bookings")
    .select(
      "id, location_id, customer_id, guest_name, guest_email, party_size, starts_at, ends_at, " +
        "duration_minutes, channel, capture_source, origin, status, cancelled_at, notes, created_at, version",
    )
    .eq("organization_id", DEFAULT_ORG_ID)
    .gte("starts_at", fromIso)
    .lte("starts_at", toIso)
    .order("starts_at", { ascending: true });
  if (locationId) query = query.eq("location_id", locationId);
  if (status) query = query.eq("status", status);
  if (q) {
    // Strip PostgREST `.or()` operators and wildcards from user input.
    const safe = q.replace(/[(),%_\\]/g, " ").trim();
    if (safe) query = query.or(`guest_name.ilike.%${safe}%,guest_email.ilike.%${safe}%`);
  }

  const { data, error } = await query;
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ bookings: (data ?? []) as unknown as BookingRow[] });
}

interface CreateBookingBody {
  location_id: string;
  date: string;
  start_time: string;
  duration_minutes?: number;
  party_size?: number;
  guest_name: string;
  guest_email?: string | null;
  channel?: string;
  notes?: string | null;
  capture_source?: string;
}

/** Shape returned by the select above (untyped Supabase client → cast). */
interface BookingRow {
  id: string;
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

  // ── Validation (server-side, per the brief) ──────────────────────────────
  const errors: string[] = [];
  if (!body.location_id) errors.push("location_id is required");
  if (!body.date || !DAY_RE.test(body.date)) errors.push("date must be YYYY-MM-DD");
  if (!body.start_time) errors.push("start_time is required");
  const startMin = body.start_time ? timeToMinutes(body.start_time) : null;
  if (body.start_time && startMin === null) errors.push("start_time must be HH:MM");
  const duration = body.duration_minutes ?? 30;
  if (!Number.isInteger(duration) || duration <= 0 || duration > 600) {
    errors.push("duration_minutes must be an integer between 1 and 600");
  }
  const partySize = body.party_size ?? 2;
  if (!Number.isInteger(partySize) || partySize < 1 || partySize > 100) {
    errors.push("party_size must be an integer between 1 and 100");
  }
  const guestName = body.guest_name?.trim();
  if (!guestName) errors.push("guest_name is required");
  const guestEmail = body.guest_email?.trim() || null;
  if (guestEmail && !isPlausibleEmail(guestEmail)) errors.push("guest_email is not a valid email");
  const channel = body.channel ?? "other";
  if (!["messenger", "instagram", "other"].includes(channel)) errors.push("invalid channel");
  const captureSource = body.capture_source ?? "form";
  if (!["form", "calendar_click", "calendar_import", "calendar_edit"].includes(captureSource)) {
    errors.push("invalid capture_source");
  }
  if (errors.length > 0) return Response.json({ error: "Validation failed", details: errors }, { status: 422 });

  const allowed = await getAllowedLocationIds(
    session.user.userId,
    session.user.role === "owner" || session.user.role === "admin",
  );
  if (allowed !== null && !allowed.includes(body.location_id)) {
    return Response.json({ error: "Forbidden for this location" }, { status: 403 });
  }

  const supabase = getSupabaseServerClient();
  const actorId = session.user.userId ?? null;
  const startsAt = bangkokInstant(body.date, startMin!);

  // Link the guest to the shared customer reference when an email exists.
  // No email → no customer row; the booking stays self-describing.
  let customerId: string | null = null;
  if (guestEmail) {
    const emailNorm = guestEmail.toLowerCase().slice(0, EMAIL_NORM_MAX);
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
          display_name: guestName,
          first_source: "booking",
          created_by: actorId,
        })
        .select("id")
        .single();
      if (custErr) return Response.json({ error: custErr.message }, { status: 500 });
      customerId = (inserted as unknown as { id: string }).id;
    }
  }

  const { data: booking, error: insErr } = await supabase
    .from("bookings")
    .insert({
      organization_id: DEFAULT_ORG_ID,
      location_id: body.location_id,
      customer_id: customerId,
      guest_name: guestName,
      guest_email: guestEmail,
      party_size: partySize,
      starts_at: startsAt,
      duration_minutes: duration,
      channel,
      capture_source: captureSource,
      origin: "operate",
      status: "confirmed",
      notes: body.notes?.trim() || null,
      created_by: actorId,
      ...deriveColumns(body.date, startMin!, duration),
    })
    .select(
      "id, location_id, customer_id, guest_name, guest_email, party_size, starts_at, ends_at, " +
        "duration_minutes, channel, capture_source, origin, status, cancelled_at, notes, created_at, version",
    )
    .single();
  if (insErr) return Response.json({ error: insErr.message }, { status: 500 });

  void writeAuditLog({
    userId: actorId,
    action: "bookings.create",
    moduleKey: "bookings",
    entityType: "booking",
    entityId: (booking as unknown as { id: string }).id,
    payload: { location_id: body.location_id, starts_at: startsAt, party_size: partySize, has_email: !!guestEmail },
  }).catch(() => {});

  return Response.json({ booking: booking as unknown as BookingRow }, { status: 201 });
}
