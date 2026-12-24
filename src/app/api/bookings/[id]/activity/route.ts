import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import { hasModuleAccess } from "@/core/permissions/guards";
import { getUserPermissionsFromSession } from "@/core/permissions/server";

/**
 * Booking activity (V4 B06 — collapsed history): audit entries for one
 * booking, newest first. Read-only, module access required.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const perms = await getUserPermissionsFromSession(session);
  if (!hasModuleAccess(perms, "bookings")) return Response.json({ error: "Forbidden" }, { status: 403 });

  const { id } = await params;
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from("audit_logs")
    .select("id, action, created_at, payload, users(name)")
    .eq("entity_type", "booking")
    .eq("entity_id", id)
    .order("created_at", { ascending: false })
    .limit(30);
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({
    activity: (data ?? []) as unknown as Array<{
      id: string;
      action: string;
      created_at: string;
      payload: Record<string, unknown> | null;
      users?: { name?: string | null } | null;
    }>,
  });
}
