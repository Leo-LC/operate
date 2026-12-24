import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import { DEFAULT_ORG_ID } from "@/lib/constants";
import { isOperationalAdmin } from "@/core/permissions/guards";
import { shopCodeFromSlug, shopCodeFromName } from "@/lib/shops";
import { normalizeShopColor } from "@/lib/shop-colors";
import { BookingsClient } from "@/modules/bookings/components/BookingsClient";
import type { BookingShop } from "@/modules/bookings/types";
import "./bookings.css";

function todayBangkok(): string {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return fmt.format(new Date());
}

export default async function BookingsPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/");

  const supabase = getSupabaseServerClient();
  const { data: locs } = await supabase
    .from("locations")
    .select("id, name, slug, color")
    .eq("organization_id", DEFAULT_ORG_ID)
    .eq("is_active", true)
    .order("name");

  // Canonical shops first (registry order), any ad-hoc location after.
  const all: BookingShop[] = (locs ?? []).map((l) => ({
    id: l.id as string,
    name: l.name as string,
    code: shopCodeFromSlug((l.slug as string) ?? "") ?? shopCodeFromName(l.name as string) ?? null,
    color: normalizeShopColor((l.color as string) ?? null),
  }));
  const canonical = all.filter((s) => s.code !== null);
  const others = all.filter((s) => s.code === null);
  const locations = [...canonical, ...others];
  if (locations.length === 0) {
    return <div className="text-sm text-muted-foreground">No active locations.</div>;
  }

  return (
    <BookingsClient
      locations={locations}
      initialDate={todayBangkok()}
      canManage={isOperationalAdmin(session.user.role)}
    />
  );
}
