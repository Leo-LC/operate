import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import { hasModuleAccess, isOperationalAdmin } from "@/core/permissions/guards";
import { getUserPermissionsFromSession } from "@/core/permissions/server";
import { writeAuditLog } from "@/modules/admin/lib/audit";

/**
 * Indicative per-shop booking capacity (V4 B15, owner/management only).
 * GET   → { settings: [{ location_id, capacity_warning }] }
 * PATCH { location_id, capacity_warning|null } → upsert (null = unknown).
 * Advisory only: the UI warns above the limit, it never blocks a booking.
 */
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const perms = await getUserPermissionsFromSession(session);
  if (!hasModuleAccess(perms, "bookings")) return Response.json({ error: "Forbidden" }, { status: 403 });

  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from("location_bookings_settings")
    .select("location_id, capacity_warning");
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({
    settings: (data ?? []) as unknown as Array<{ location_id: string; capacity_warning: number | null }>,
  });
}

interface PatchBody {
  location_id: string;
  capacity_warning: number | null;
}

export async function PATCH(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!isOperationalAdmin(session.user.role)) {
    return Response.json({ error: "Owners/admins only" }, { status: 403 });
  }
  const perms = await getUserPermissionsFromSession(session);
  if (!hasModuleAccess(perms, "bookings", true)) return Response.json({ error: "Forbidden" }, { status: 403 });

  let body: PatchBody;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  if (!body.location_id) return Response.json({ error: "location_id is required" }, { status: 400 });
  const warning = body.capacity_warning;
  if (warning !== null && (!Number.isInteger(warning) || warning < 1)) {
    return Response.json({ error: "capacity_warning must be a positive integer or null" }, { status: 422 });
  }

  const supabase = getSupabaseServerClient();
  const { error } = await supabase
    .from("location_bookings_settings")
    .upsert(
      {
        location_id: body.location_id,
        capacity_warning: warning,
        updated_by: session.user.userId ?? null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "location_id" },
    );
  if (error) return Response.json({ error: error.message }, { status: 500 });

  void writeAuditLog({
    userId: session.user.userId ?? null,
    action: "bookings.settings.update",
    moduleKey: "bookings",
    entityType: "location_bookings_settings",
    entityId: body.location_id,
    payload: { capacity_warning: warning },
  }).catch(() => {});

  return Response.json({ ok: true });
}
