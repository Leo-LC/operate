import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import { hasModuleAccess, isOperationalAdmin } from "@/core/permissions/guards";
import { getUserPermissionsFromSession, getAllowedLocationIds } from "@/core/permissions/server";
import { DEFAULT_ORG_ID } from "@/lib/constants";
import { writeAuditLog } from "@/modules/admin/lib/audit";
import { bangkokInstant, isPlausibleEmail, timeToMinutes } from "@/modules/bookings/lib/time";

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Current-row shape for the read-back (untyped Supabase client → cast). */
interface CurrentBookingRow {
  id: string;
  location_id: string;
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
  duration_minutes?: number;
  party_size?: number;
  guest_name?: string;
  guest_email?: string | null;
  channel?: string;
  notes?: string | null;
  status?: string;
  /** Optimistic concurrency: reject the update when the row moved since read. */
  version?: number;
}

/**
 * PATCH /api/bookings/[id] — edit, reschedule, move shop, cancel.
 * All changes flow through the same endpoint; a shop move keeps the same
 * booking row (identity preserved). Cancellation is a status change, not a
 * delete, so history and audit survive.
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
      "id, organization_id, location_id, guest_name, guest_email, party_size, starts_at, " +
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
  const touchedLocations = [current.location_id as string];
  if (body.location_id && body.location_id !== current.location_id) touchedLocations.push(body.location_id);
  if (allowed !== null && touchedLocations.some((l) => !allowed.includes(l))) {
    return Response.json({ error: "Forbidden for this location" }, { status: 403 });
  }

  if (typeof body.version === "number" && body.version !== (current.version as number)) {
    return Response.json({ error: "The booking was modified elsewhere — reload it" }, { status: 409 });
  }

  // ── Resolve the new values (unchanged = current) ─────────────────────────
  const errors: string[] = [];
  const newLocationId = body.location_id ?? (current.location_id as string);

  let startsAt: string | null = null;
  if (body.date !== undefined || body.start_time !== undefined) {
    // Rescheduling: both date and time are re-derived from the submitted pair.
    // When only one is submitted, the other comes from the stored instant
    // (Bangkok wall clock).
    const date = body.date ?? undefined;
    const time = body.start_time ?? undefined;
    if (date !== undefined && !DAY_RE.test(date)) errors.push("date must be YYYY-MM-DD");
    const minutes = time !== undefined ? timeToMinutes(time) : null;
    if (time !== undefined && minutes === null) errors.push("start_time must be HH:MM");
    if (!errors.length && (!date || minutes === null)) {
      // One-sided change: reconstruct the missing half from the stored instant.
      const shifted = new Date(new Date(current.starts_at as string).getTime() + 7 * 3600_000);
      const storedDate = shifted.toISOString().slice(0, 10);
      const storedMinutes = shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
      startsAt = bangkokInstant(date ?? storedDate, minutes ?? storedMinutes);
    } else if (!errors.length) {
      startsAt = bangkokInstant(date!, minutes!);
    }
  }

  const duration = body.duration_minutes ?? (current.duration_minutes as number);
  if (!Number.isInteger(duration) || duration <= 0 || duration > 600) {
    errors.push("duration_minutes must be an integer between 1 and 600");
  }
  const partySize = body.party_size ?? (current.party_size as number);
  if (!Number.isInteger(partySize) || partySize < 1 || partySize > 100) {
    errors.push("party_size must be an integer between 1 and 100");
  }
  const guestName = body.guest_name?.trim() || (current.guest_name as string);
  const guestEmail =
    body.guest_email === undefined ? (current.guest_email as string | null) : body.guest_email?.trim() || null;
  if (guestEmail && !isPlausibleEmail(guestEmail)) errors.push("guest_email is not a valid email");
  const channel = body.channel ?? (current.channel as string);
  if (!["messenger", "instagram", "other"].includes(channel)) errors.push("invalid channel");
  const status = body.status ?? (current.status as string);
  if (!["confirmed", "cancelled"].includes(status)) errors.push("invalid status");
  if (errors.length > 0) return Response.json({ error: "Validation failed", details: errors }, { status: 422 });

  // Re-link the shared customer reference when the email changed (an email
  // added to a previously email-less booking creates/links a customer).
  let customerId: string | null | undefined;
  if (guestEmail && guestEmail !== (current.guest_email as string | null)) {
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

  const updates: Record<string, unknown> = {
    location_id: newLocationId,
    guest_name: guestName,
    guest_email: guestEmail,
    party_size: partySize,
    duration_minutes: duration,
    channel,
    status,
    notes: body.notes === undefined ? (current.notes as string | null) : body.notes?.trim() || null,
    updated_at: new Date().toISOString(),
    version: (current.version as number) + 1,
  };
  if (startsAt) updates.starts_at = startsAt;
  if (customerId !== undefined) updates.customer_id = customerId;
  if (status === "cancelled" && current.status !== "cancelled") updates.cancelled_at = new Date().toISOString();
  if (status === "confirmed" && current.status === "cancelled") updates.cancelled_at = null;

  const { data: updated, error: updErr } = await supabase
    .from("bookings")
    .update(updates)
    .eq("id", id)
    .select(
      "id, location_id, customer_id, guest_name, guest_email, party_size, starts_at, ends_at, " +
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
      after: { location_id: newLocationId, starts_at: startsAt ?? current.starts_at, status, version: updates.version },
    },
  }).catch(() => {});

  return Response.json({ booking: updated as unknown as Record<string, unknown> });
}
