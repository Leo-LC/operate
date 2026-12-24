import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import { hasModuleAccess, isOperationalAdmin } from "@/core/permissions/guards";
import { getUserPermissionsFromSession, getAllowedLocationIds } from "@/core/permissions/server";
import { DEFAULT_ORG_ID } from "@/lib/constants";
import { writeAuditLog } from "@/modules/admin/lib/audit";
import { bangkokInstant, isPlausibleEmail, timeToMinutes } from "@/modules/bookings/lib/time";
import { LATEST_START_MIN, DAY_START_MIN, NATIVE_DURATION_MIN } from "@/modules/bookings/lib/validation";

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Current-row shape for the read-back (untyped Supabase client → cast). */
interface CurrentBookingRow {
  id: string;
  location_id: string;
  origin: string;
  guest_name: string;
  guest_email: string | null;
  party_size: number;
  starts_at: string;
  duration_minutes: number;
  channel: string;
  status: string;
  notes: string | null;
  version: number;
}

interface UpdateBookingBody {
  location_id?: string;
  date?: string;
  start_time?: string;
  party_size?: number;
  guest_name?: string;
  guest_email?: string | null;
  channel?: string;
  notes?: string | null;
  status?: string;
  /** Explicit marketing consent — only recorded when true, never withdrawn here. */
  marketing_opt_in?: boolean;
  /** Optimistic concurrency: reject the update when the row moved since read. */
  version?: number;
}

/**
 * PATCH /api/bookings/[id] — edit, reschedule, move shop, cancel (V4).
 * All changes flow through one endpoint; a shop move keeps the same booking
 * row (identity preserved). Native bookings stay exactly 30 minutes — the
 * duration is not editable and not sent by the UI. Cancellation is a status
 * change, not a delete, so history and audit survive.
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await getServerSession(authOptions);
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!isOperationalAdmin(session.user.role)) {
    return Response.json({ error: "Owners/admins only" }, { status: 403 });
  }
  const perms = await getUserPermissionsFromSession(session);
  if (!hasModuleAccess(perms, "bookings", true)) return Response.json({ error: "Forbidden" }, { status: 403 });

  const { id } = await params;
  let body: UpdateBookingBody;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const supabase = getSupabaseServerClient();
  const { data: currentRaw, error: readErr } = await supabase
    .from("bookings")
    .select(
      "id, organization_id, location_id, origin, guest_name, guest_email, party_size, starts_at, " +
        "duration_minutes, channel, status, notes, version",
    )
    .eq("id", id)
    .eq("organization_id", DEFAULT_ORG_ID)
    .single();
  if (readErr || !currentRaw) return Response.json({ error: "Booking not found" }, { status: 404 });
  const current = currentRaw as unknown as CurrentBookingRow;

  const allowed = await getAllowedLocationIds(
    session.user.userId,
    session.user.role === "owner" || session.user.role === "admin",
  );
  const touchedLocations = [current.location_id];
  if (body.location_id && body.location_id !== current.location_id) touchedLocations.push(body.location_id);
  if (allowed !== null && touchedLocations.some((l) => !allowed.includes(l))) {
    return Response.json({ error: "Forbidden for this location" }, { status: 403 });
  }

  if (typeof body.version === "number" && body.version !== current.version) {
    return Response.json({ error: "The booking was modified elsewhere — reload it" }, { status: 409 });
  }

  // ── Resolve the new values (unchanged = current) ─────────────────────────
  const errors: string[] = [];
  const newLocationId = body.location_id ?? current.location_id;
  const isNative = current.origin === "operate";
  // Native bookings are fixed at 30 minutes; external rows keep their length.
  const duration = isNative ? NATIVE_DURATION_MIN : current.duration_minutes;

  // Effective Bangkok wall clock: submitted pair wins, missing halves come
  // from the stored instant. The derived columns are recomputed every time.
  const shifted = new Date(new Date(current.starts_at).getTime() + 7 * 3600_000);
  const storedDate = shifted.toISOString().slice(0, 10);
  const storedMinutes = shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
  const effDate = body.date ?? storedDate;
  const effStartMin = body.start_time !== undefined ? timeToMinutes(body.start_time) : storedMinutes;
  if (body.date !== undefined && !DAY_RE.test(effDate)) errors.push("date must be YYYY-MM-DD");
  if (body.start_time !== undefined) {
    if (effStartMin === null) errors.push("start_time must be HH:MM");
    else if (isNative && (effStartMin < DAY_START_MIN || effStartMin > LATEST_START_MIN)) {
      errors.push("start must be between 09:00 and 20:30 (Bangkok)");
    }
  }
  const startsAt = bangkokInstant(effDate, effStartMin ?? storedMinutes);

  const partySize = body.party_size ?? current.party_size;
  if (!Number.isInteger(partySize) || partySize < 1 || partySize > 100) {
    errors.push("party_size must be an integer between 1 and 100");
  }
  const guestName = body.guest_name?.trim() || current.guest_name;
  const guestEmail =
    body.guest_email === undefined ? current.guest_email : body.guest_email?.trim() || null;
  if (guestEmail && !isPlausibleEmail(guestEmail)) errors.push("guest_email is not a valid email");
  const channel = body.channel ?? current.channel;
  if (!["messenger", "instagram", "email", "phone", "other"].includes(channel)) errors.push("invalid channel");
  const status = body.status ?? current.status;
  if (!["confirmed", "cancelled"].includes(status)) errors.push("invalid status");
  if (errors.length > 0) return Response.json({ error: "Validation failed", details: errors }, { status: 422 });

  // Re-link the shared customer reference when the email changed (an email
  // added to a previously email-less booking creates/links a customer).
  let customerId: string | null | undefined;
  if (guestEmail && guestEmail !== current.guest_email) {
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
          display_name: guestName,
          first_source: "booking",
          created_by: session.user.userId ?? null,
        })
        .select("id")
        .single();
      if (custErr) return Response.json({ error: custErr.message }, { status: 500 });
      customerId = (inserted as unknown as { id: string }).id;
    }
  }

  // Marketing consent: explicit and positive only — never inferred, and
  // unchecking never erases an existing consent record. (Select-then-insert:
  // the live-consent unique index is partial, which upserts cannot target.)
  if (body.marketing_opt_in && customerId) {
    const { data: liveConsent } = await supabase
      .from("customer_consents")
      .select("id")
      .eq("customer_id", customerId)
      .eq("channel", "email_marketing")
      .eq("status", "granted")
      .limit(1);
    if (!liveConsent || liveConsent.length === 0) {
      await supabase.from("customer_consents").insert({
        customer_id: customerId,
        channel: "email_marketing",
        status: "granted",
        evidence: { source: "booking_form", decided_by: session.user.userId ?? null },
        decided_at: new Date().toISOString(),
      });
    }
  }

  const updates: Record<string, unknown> = {
    location_id: newLocationId,
    guest_name: guestName,
    guest_email: guestEmail,
    party_size: partySize,
    channel,
    status,
    notes: body.notes === undefined ? current.notes : body.notes?.trim() || null,
    updated_at: new Date().toISOString(),
    version: current.version + 1,
    starts_at: startsAt,
    duration_minutes: duration,
    booking_date: effDate,
    ends_at: bangkokInstant(effDate, (effStartMin ?? storedMinutes) + duration),
  };
  if (customerId !== undefined) updates.customer_id = customerId;
  if (status === "cancelled" && current.status !== "cancelled") updates.cancelled_at = new Date().toISOString();
  if (status === "confirmed" && current.status === "cancelled") updates.cancelled_at = null;

  const { data: updated, error: updErr } = await supabase
    .from("bookings")
    .update(updates)
    .eq("id", id)
    .select(
      "id, reference, location_id, customer_id, guest_name, guest_email, party_size, starts_at, ends_at, " +
        "duration_minutes, channel, capture_source, origin, status, cancelled_at, notes, created_at, version",
    )
    .single();
  if (updErr) return Response.json({ error: updErr.message }, { status: 500 });

  void writeAuditLog({
    userId: session.user.userId ?? null,
    action: "bookings.update",
    moduleKey: "bookings",
    entityType: "booking",
    entityId: id,
    payload: {
      before: { location_id: current.location_id, starts_at: current.starts_at, status: current.status, version: current.version },
      after: { location_id: newLocationId, starts_at: startsAt, status, version: updates.version },
    },
  }).catch(() => {});

  return Response.json({ booking: updated as unknown as Record<string, unknown> });
}
