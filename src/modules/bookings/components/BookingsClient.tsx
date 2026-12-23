"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronLeftIcon, ChevronRightIcon, CalendarIcon, ListIcon, PlusIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ViewToggle } from "@/components/ui/view-toggle";
import { ShopSingleSelect } from "@/components/ui/filters/ShopSingleSelect";
import { shopColorStyle } from "@/lib/shop-colors";
import { DayCalendar } from "@/modules/bookings/components/DayCalendar";
import { BookingDrawer, type DrawerPrefill } from "@/modules/bookings/components/BookingDrawer";
import { instantToBangkok, minutesToTime } from "@/modules/bookings/lib/time";
import type { OverlapSource } from "@/modules/bookings/lib/overlap";
import { CHANNEL_LABELS, type Booking, type BookingShop } from "@/modules/bookings/types";

type View = "calendar" | "list";
/** Bookings fetch window around the selected date (list view horizon). */
const LIST_BACK_DAYS = 7;
const LIST_FORWARD_DAYS = 14;

interface Props {
  locations: BookingShop[];
  initialDate: string;
  canEdit: boolean;
}

export function BookingsClient({ locations, initialDate, canEdit }: Props) {
  const [date, setDate] = useState(initialDate);
  const [shopId, setShopId] = useState(""); // "" = all shops
  const [view, setView] = useState<View>("calendar");
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [drawer, setDrawer] = useState<{
    open: boolean;
    mode: "create" | "edit";
    booking: Booking | null;
    prefill: DrawerPrefill | null;
  }>({ open: false, mode: "create", booking: null, prefill: null });

  const shopOptions = useMemo(
    () => locations.map((l) => ({ id: l.id, name: l.name, color: l.color ?? undefined })),
    [locations],
  );
  const shopName = useCallback(
    (id: string) => locations.find((l) => l.id === id)?.name ?? id,
    [locations],
  );
  const shopColor = useCallback(
    (id: string) => locations.find((l) => l.id === id)?.color ?? null,
    [locations],
  );

  const visibleShops = useMemo(
    () => (shopId ? locations.filter((l) => l.id === shopId) : locations),
    [locations, shopId],
  );

  const fetchWindow = useMemo(() => {
    const from = addDays(date, view === "calendar" ? 0 : -LIST_BACK_DAYS);
    const to = addDays(date, view === "calendar" ? 0 : LIST_FORWARD_DAYS);
    return { from, to };
  }, [date, view]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ from: fetchWindow.from, to: fetchWindow.to });
      const res = await fetch(`/api/bookings?${params}`);
      const json = (await res.json().catch(() => ({}))) as { bookings?: Booking[]; error?: string };
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      setBookings(json.bookings ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Chargement impossible");
    } finally {
      setLoading(false);
    }
  }, [fetchWindow.from, fetchWindow.to]);

  useEffect(() => {
    void load();
  }, [load]);

  /** Today's minutes-of-day for the now-line (null = another day). */
  const nowMinutes = useMemo(() => {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    if (today !== date) return null;
    const now = new Date(Date.now() + 7 * 3600_000);
    return now.getUTCHours() * 60 + now.getUTCMinutes();
  }, [date]);

  const dayBookings = useMemo(
    () => bookings.filter((b) => instantToBangkok(b.starts_at).date === date),
    [bookings, date],
  );

  const filteredList = useMemo(() => {
    const q = query.trim().toLowerCase();
    return dayBookings
      .filter((b) => (shopId ? b.location_id === shopId : true))
      .filter((b) =>
        q
          ? b.guest_name.toLowerCase().includes(q) || (b.guest_email ?? "").toLowerCase().includes(q)
          : true,
      );
  }, [dayBookings, shopId, query]);

  /** Same-shop, same-day, confirmed bookings for the drawer overlap projection. */
  const drawerOverlapSources = useCallback(
    (locationId: string, drawerDate: string, excludeId?: string): OverlapSource[] =>
      bookings
        .filter((b) => b.id !== excludeId && b.location_id === locationId && b.status === "confirmed")
        .filter((b) => instantToBangkok(b.starts_at).date === drawerDate)
        .map((b) => ({
          startMin: instantToBangkok(b.starts_at).minutes,
          endMin: instantToBangkok(b.starts_at).minutes + b.duration_minutes,
          partySize: b.party_size,
          status: b.status,
        })),
    [bookings],
  );

  function openCreate(locationId?: string, minutes?: number) {
    if (!canEdit) return;
    setDrawer({
      open: true,
      mode: "create",
      booking: null,
      prefill: { locationId: locationId ?? (shopId || locations[0].id), date, minutes: minutes ?? 540 },
    });
  }

  function openEdit(booking: Booking) {
    setDrawer({ open: true, mode: "edit", booking, prefill: null });
  }

  const dateLabel = new Date(`${date}T12:00:00Z`).toLocaleDateString("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "short",
  });

  return (
    <div>
      {/* ── Toolbar ─────────────────────────────────────────────────────────── */}
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <Button variant="ghost" size="icon-sm" aria-label="Jour précédent" onClick={() => setDate(addDays(date, -1))}>
            <ChevronLeftIcon />
          </Button>
          <span style={{ fontSize: 13, fontWeight: 500, color: "var(--fg)", minWidth: 150, textAlign: "center", textTransform: "capitalize" }}>
            {dateLabel}
          </span>
          <Button variant="ghost" size="icon-sm" aria-label="Jour suivant" onClick={() => setDate(addDays(date, 1))}>
            <ChevronRightIcon />
          </Button>
          <Button variant="outline" size="sm" onClick={() => setDate(initialDate)}>
            Aujourd’hui
          </Button>
        </div>

        <ShopSingleSelect options={shopOptions} value={shopId} onChange={setShopId} allowAll />

        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 10 }}>
          <ViewToggle
            ariaLabel="Vue"
            value={view}
            onChange={setView}
            options={[
              { value: "calendar", label: "Calendrier", icon: CalendarIcon },
              { value: "list", label: "Liste", icon: ListIcon },
            ]}
          />
          {canEdit && (
            <Button size="sm" onClick={() => openCreate()}>
              <PlusIcon /> New booking
            </Button>
          )}
        </div>
      </div>

      {/* ── Calendar view ───────────────────────────────────────────────────── */}
      {view === "calendar" && (
        <>
          <DayCalendar
            shops={visibleShops}
            bookings={dayBookings}
            date={date}
            nowMinutes={nowMinutes}
            canEdit={canEdit}
            onEmptyClick={(locationId, minutes) => openCreate(locationId, minutes)}
            onBookingClick={openEdit}
          />
          <p style={{ marginTop: 8, fontSize: 11.5, color: "var(--fg-4)" }}>
            Walk-ins exclus des totaux · clic sur une colonne = nouvelle résa à cette heure
          </p>
        </>
      )}

      {/* ── List view ───────────────────────────────────────────────────────── */}
      {view === "list" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <input
            style={{
              width: "100%",
              maxWidth: 340,
              height: 34,
              padding: "0 10px",
              borderRadius: "var(--r-sm)",
              border: "1px solid var(--line)",
              background: "var(--bg-2)",
              color: "var(--fg)",
              fontSize: 13,
              outline: "none",
            }}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Rechercher un invité ou un email…"
          />
          {loading ? (
            <p style={{ fontSize: 12.5, color: "var(--fg-4)" }}>Chargement…</p>
          ) : filteredList.length === 0 ? (
            <p style={{ fontSize: 12.5, color: "var(--fg-4)" }}>Aucune réservation sur la période.</p>
          ) : (
            <div style={{ border: "1px solid var(--line)", borderRadius: "var(--r-lg)", background: "var(--surface)", overflow: "hidden" }}>
              {filteredList.map((b) => {
                const start = instantToBangkok(b.starts_at);
                const cancelled = b.status === "cancelled";
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => openEdit(b)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      width: "100%",
                      textAlign: "left",
                      padding: "9px 12px",
                      borderBottom: "1px solid var(--line)",
                      background: "transparent",
                      cursor: "pointer",
                      opacity: cancelled ? 0.5 : 1,
                    }}
                  >
                    <span style={{ fontSize: 12, color: "var(--fg-3)", fontVariantNumeric: "tabular-nums", width: 92, flexShrink: 0 }}>
                      {formatDateLabel(start.date)}{" "}
                      {minutesToTime(start.minutes)}–{minutesToTime(start.minutes + b.duration_minutes)}
                    </span>
                    <span className="shop-dot" style={shopColorStyle(shopColor(b.location_id)) ?? undefined} aria-hidden="true" />
                    <span style={{ fontSize: 12, color: "var(--fg-3)", width: 84, flexShrink: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {shopName(b.location_id)}
                    </span>
                    <span style={{ fontSize: 13, fontWeight: 500, color: "var(--fg)", flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", textDecoration: cancelled ? "line-through" : "none" }}>
                      {b.guest_name}
                      {!b.guest_email && (
                        <span aria-hidden="true" title="Sans email — pas de confirmation possible" style={{ display: "inline-block", width: 7, height: 7, borderRadius: 99, background: "var(--warn)", marginLeft: 7, verticalAlign: "middle" }} />
                      )}
                    </span>
                    <span style={{ fontSize: 12, color: "var(--fg-3)", fontVariantNumeric: "tabular-nums", flexShrink: 0 }}>{b.party_size} p.</span>
                    <span style={{ fontSize: 11, color: "var(--fg-4)", flexShrink: 0, width: 84, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {CHANNEL_LABELS[b.channel]}
                    </span>
                    {cancelled && (
                      <span style={{ fontSize: 10.5, color: "var(--bad)", border: "1px solid var(--bad)", borderRadius: "var(--r-pill)", padding: "1px 8px", flexShrink: 0 }}>
                        annulée
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      <BookingDrawer
        open={drawer.open}
        mode={drawer.mode}
        shops={shopOptions}
        booking={drawer.booking}
        prefill={drawer.prefill}
        overlapSources={
          drawer.open
            ? drawerOverlapSources(
                drawer.mode === "edit" && drawer.booking ? drawer.booking.location_id : drawer.prefill?.locationId ?? "",
                drawer.mode === "edit" && drawer.booking ? instantToBangkok(drawer.booking.starts_at).date : drawer.prefill?.date ?? date,
                drawer.mode === "edit" && drawer.booking ? drawer.booking.id : undefined,
              )
            : []
        }
        onClose={() => setDrawer((d) => ({ ...d, open: false }))}
        onSaved={load}
      />
    </div>
  );
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function formatDateLabel(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
}
