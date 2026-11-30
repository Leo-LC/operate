import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import { hasModuleAccess } from "@/core/permissions/guards";
import { getUserPermissionsFromSession } from "@/core/permissions/server";
import { DEFAULT_ORG_ID } from "@/lib/constants";

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const perms = await getUserPermissionsFromSession(session);
  if (!hasModuleAccess(perms, "schedules")) return Response.json({ error: "Forbidden" }, { status: 403 });

  const supabase = getSupabaseServerClient();
  // Schedule et shifts sont indépendants (tous deux keyés sur params.id) :
  // en parallèle. Un schedule absent répond 404 comme avant.
  const [{ data: schedule, error: sErr }, { data: shifts, error: shErr }] = await Promise.all([
    supabase
      .from("schedules")
      .select("*, locations ( name )")
      .eq("id", params.id)
      .eq("organization_id", DEFAULT_ORG_ID)
      .is("deleted_at", null)
      .single(),
    supabase
      .from("schedule_shifts")
      .select("id, schedule_id, employee_id, shift_date, start_time, end_time, break_minutes, notes, employees ( first_name, last_name )")
      .eq("schedule_id", params.id),
  ]);

  if (sErr) return Response.json({ error: sErr.message }, { status: 404 });
  if (shErr) return Response.json({ error: shErr.message }, { status: 500 });

  type ShiftRow = { id: string; schedule_id: string; employee_id: string; shift_date: string; start_time: string | null; end_time: string | null; break_minutes: number; notes: string | null; employees: { first_name: string; last_name: string } | null };
  const mappedShifts = (shifts as unknown as ShiftRow[]).map((sh) => ({
    ...sh,
    employee_name: sh.employees ? `${sh.employees.first_name} ${sh.employees.last_name}` : null,
    employees: undefined,
  }));

  return Response.json({
    ...schedule,
    location_name: (schedule.locations as { name: string } | null)?.name ?? null,
    locations: undefined,
    shifts: mappedShifts,
  });
}

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const perms = await getUserPermissionsFromSession(session);
  if (!hasModuleAccess(perms, "schedules")) return Response.json({ error: "Forbidden" }, { status: 403 });

  let body: Partial<{ name: string; status: string; week_start_date: string }>;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const validStatuses = ["draft", "published", "archived"] as const;
  const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (body.name) updates.name = body.name.trim();
  if (body.status && validStatuses.includes(body.status as (typeof validStatuses)[number])) {
    updates.status = body.status;
  }
  if (body.week_start_date && /^\d{4}-\d{2}-\d{2}$/.test(body.week_start_date)) {
    updates.week_start_date = body.week_start_date;
  }

  const supabase = getSupabaseServerClient();

  // When week_start_date changes, remap all existing shifts by the same offset
  if (updates.week_start_date) {
    const { data: current } = await supabase
      .from("schedules")
      .select("week_start_date")
      .eq("id", params.id)
      .eq("organization_id", DEFAULT_ORG_ID)
      .single();

    if (current && current.week_start_date !== updates.week_start_date) {
      const offsetDays = Math.round(
        (new Date(updates.week_start_date as string).getTime() - new Date(current.week_start_date).getTime()) / 86400000
      );
      const { data: shifts } = await supabase
        .from("schedule_shifts")
        .select("employee_id, shift_date, start_time, end_time, break_minutes, notes")
        .eq("schedule_id", params.id);

      if (shifts && shifts.length > 0) {
        const toInsert = shifts.map((s) => {
          const d = new Date(s.shift_date);
          d.setUTCDate(d.getUTCDate() + offsetDays);
          return {
            schedule_id: params.id,
            employee_id: s.employee_id,
            shift_date: d.toISOString().slice(0, 10),
            start_time: s.start_time,
            end_time: s.end_time,
            break_minutes: s.break_minutes,
            notes: s.notes,
          };
        });
        await supabase.from("schedule_shifts").delete().eq("schedule_id", params.id);
        await supabase.from("schedule_shifts").insert(toInsert);
      }
    }
  }

  const { data, error } = await supabase
    .from("schedules")
    .update(updates)
    .eq("id", params.id)
    .eq("organization_id", DEFAULT_ORG_ID)
    .is("deleted_at", null)
    .select()
    .single();

  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json(data);
}

export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const perms = await getUserPermissionsFromSession(session);
  if (!hasModuleAccess(perms, "schedules")) return Response.json({ error: "Forbidden" }, { status: 403 });

  const supabase = getSupabaseServerClient();
  const { error } = await supabase
    .from("schedules")
    .update({ deleted_at: new Date().toISOString(), status: "archived", updated_at: new Date().toISOString() })
    .eq("id", params.id)
    .eq("organization_id", DEFAULT_ORG_ID);

  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ ok: true });
}
