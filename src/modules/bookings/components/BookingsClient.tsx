"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarRangeIcon, ChevronLeftIcon, ChevronRightIcon, ListIcon, PlusIcon, SearchIcon, TableIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { PillButton } from "@/components/ui/pill-button";
import { ControlledTabs } from "@/components/ui/module-tabs";
import type { ControlledTab } from "@/components/ui/module-tabs";
import { shopColorStyle } from "@/lib/shop-colors";
import { BookingCalendar, type CalendarHandle, type CalendarMode } from "@/modules/bookings/components/BookingCalendar";
import { DatePopover } from "@/modules/bookings/components/DatePopover";
import { BookingDrawer } from "@/modules/bookings/components/BookingDrawer";
import { BookingDetailDrawer } from "@/modules/bookings/components/BookingDetailDrawer";
import { GroupDrawer, RescheduleDialog } from "@/modules/bookings/components/BookingDialogs";
import { BookingsList } from "@/modules/bookings/components/BookingsList";
import { BookingsOverview } from "@/modules/bookings/components/BookingsOverview";
import { BookingsSettings } from "@/modules/bookings/components/BookingsSettings";
import { instantToBangkok, minutesToTime } from "@/modules/bookings/lib/time";
import { type CapacitySource } from "@/modules/bookings/lib/capacity";
import type { Booking, BookingSettings, BookingShop } from "@/modules/bookings/types";
import type { ShopOption } from "@/components/ui/filters/types";

type TabValue = "calendar" | "list" | "overview" | "settings";

interface Props {
  locations: BookingShop[];
  initialDate: string;
  canManage: boolean;
}

const LAST_VIEW_KEY = "bookings:last-view";

export function BookingsClient({ locations, initialDate, canManage }: Props) {
  const [tab, setTab] = useState<TabValue>("calendar");
  const [shopId, setShopId] = useState(locations[0].id);
  const [mode, setMode] = useState<CalendarMode>("week");
  const [date, setDate] = useState(initialDate);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [settings, setSettings] = useState<BookingSettings[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchWindow, setFetchWindow] = useState<{ from: string; to: string }>({ from: initialDate, to: initialDate });
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<Booking[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const calendarRef = useRef<CalendarHandle>(null);

  // Restore the last used shop/mode/date after mount (never during render —
  // reading localStorage server-side caused a hydration mismatch).
  useEffect(() => {
    try {
      const raw = localStorage.getItem(LAST_VIEW_KEY);
      if (!raw) return;
      const v = JSON.parse(raw) as { shopId?: string; mode?: CalendarMode; date?: string };
      if (v.shopId && locations.some((l) => l.id === v.shopId)) setShopId(v.shopId);
      if (v.mode && ["day", "week", "month"].includes(v.mode)) setMode(v.mode);
      if (v.date && /^\d{4}-\d{2}-\d{2}$/.test(v.date)) setDate(v.date);
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Drawers / dialogs
  const [drawer, setDrawer] = useState<{
    kind: "create" | "edit" | "detail" | "group" | "reschedule";
    open: boolean;
    booking: Booking | null;
    prefill: { locationId: string; date: string; minutes: number } | null;
    group: { date: string; bookings: Booking[] } | null;
    reschedule: { from: { date: string; minutes: number }; to: { date: string; minutes: number }; revert: (() => void) | null } | null;
  }>({ kind: "create", open: false, booking: null, prefill: null, group: null, reschedule: null });

  useEffect(() => {
    try {
      localStorage.setItem(LAST_VIEW_KEY, JSON.stringify({ shopId, mode, date }));
    } catch {}
  }, [shopId, mode, date]);

  // Keep the FullCalendar view in sync with the Day/Week/Month switch.
  useEffect(() => {
    const view = mode === "day" ? "timeGridDay" : mode === "week" ? "timeGridWeek" : "dayGridMonth";
    calendarRef.current?.changeView(view);
    calendarRef.current?.gotoDate(date);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  const shop = locations.find((l) => l.id === shopId) ?? locations[0];
  const shopOptions: ShopOption[] = locations.map((l) => ({ id: l.id, name: l.name, color: l.color }));
  const capacityLimit = settings.find((s) => s.location_id === shopId)?.capacity_warning ?? null;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ from: fetchWindow.from, to: fetchWindow.to, location_id: shopId });
      const res = await fetch(`/api/bookings?${params}`);
      const json = (await res.json().catch(() => ({}))) as { bookings?: Booking[]; error?: string };
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      setBookings(json.bookings ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Chargement impossible");
    } finally {
      setLoading(false);
    }
  }, [fetchWindow.from, fetchWindow.to, shopId]);

  useEffect(() => {
    if (tab !== "calendar") return;
    void load();
  }, [load, tab]);

  useEffect(() => {
    if (tab === "calendar") return;
    void (async () => {
      try {
        const res = await fetch("/api/bookings/settings");
        const json = (await res.json().catch(() => ({}))) as { settings?: BookingSettings[] };
        if (res.ok) setSettings(json.settings ?? []);
      } catch {}
    })();
  }, [tab]);

  const overlapSources = useCallback(
    (forDate: string, excludeId?: string): CapacitySource[] =>
      bookings
        .filter((b) => b.id !== excludeId && b.status === "confirmed")
        .filter((b) => instantToBangkok(b.starts_at).date === forDate)
        .map((b) => {
          const s = instantToBangkok(b.starts_at);
          return {
            startMin: s.minutes,
            endMin: s.minutes + b.duration_minutes,
            partySize: b.party_size,
            status: b.status,
          };
        }),
    [bookings],
  );

  /** FullCalendar reports the visible period; shift ±1 day / week / month. */
  function shift(direction: 1 | -1) {
    const d = new Date(`${date}T00:00:00Z`);
    if (mode === "day") d.setUTCDate(d.getUTCDate() + direction);
    else if (mode === "week") d.setUTCDate(d.getUTCDate() + 7 * direction);
    else d.setUTCMonth(d.getUTCMonth() + direction, 1);
    const next = d.toISOString().slice(0, 10);
    setDate(next);
    calendarRef.current?.gotoDate(next);
  }

  async function runSearch() {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults(null);
      return;
    }
    setSearching(true);
    try {
      const from = shiftDays(initialDate, -30);
      const to = shiftDays(initialDate, 90);
      const params = new URLSearchParams({ from, to, q });
      const res = await fetch(`/api/bookings?${params}`);
      const json = (await res.json().catch(() => ({}))) as { bookings?: Booking[] };
      setSearchResults(res.ok ? json.bookings ?? [] : []);
    } catch {
      setSearchResults([]);
    } finally {
      setSearching(false);
    }
  }

  function navigateToBooking(b: Booking) {
    const day = instantToBangkok(b.starts_at).date;
    setShopId(b.location_id);
    setDate(day);
    setTab("calendar");
    setSearchOpen(false);
    setSearchResults(null);
    setSearchQuery("");
    calendarRef.current?.gotoDate(day);
    setTimeout(() => setDrawer({ kind: "detail", open: true, booking: b, prefill: null, group: null, reschedule: null }), 300);
  }

  const tabs: ControlledTab[] = canManage
    ? [
        { value: "calendar", label: "Calendar", icon: CalendarRangeIcon },
        { value: "list", label: "List", icon: ListIcon },
        { value: "overview", label: "Overview", icon: TableIcon },
        { value: "settings", label: "Settings" },
      ]
    : [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 0, minHeight: 0 }}>
      {canManage && <ControlledTabs tabs={tabs} value={tab} onChange={(v) => setTab(v as TabValue)} ariaLabel="Bookings sections" />}

      {/* ── Row 1: shop rail (shops first) ─────────────────────────────────── */}
      {tab === "calendar" && (
        <>
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: 6,
              padding: "10px 0",
              borderBottom: "1px solid var(--line)",
            }}
          >
            {locations.map((l) => {
              const active = l.id === shopId;
              return (
                <PillButton
                  key={l.id}
                  active={active}
                  className="shop-pill gap-1.5"
                  style={shopColorStyle(l.color) ?? undefined}
                  onClick={() => setShopId(l.id)}
                >
                  <span className="shop-dot" aria-hidden="true" />
                  {l.name}
                </PillButton>
              );
            })}
          </div>

          {/* ── Row 2: date range · Day/Week/Month · search · New booking ──── */}
          <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 0" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
              <Button variant="ghost" size="icon-sm" aria-label="Période précédente" onClick={() => shift(-1)}>
                <ChevronLeftIcon />
              </Button>
              <div style={{ position: "relative" }}>
                <PillButton active={pickerOpen} onClick={() => setPickerOpen((o) => !o)} aria-expanded={pickerOpen}>
                  <CalendarRangeIcon size={13} aria-hidden="true" />
                  {mode === "week" ? `Semaine du ${shortDate(weekStart(date))}` : mode === "day" ? shortDate(date) : shortMonth(date)}
                </PillButton>
                {pickerOpen && (
                  <DatePopover
                  anchor={date}
                  onPick={(d) => {
                    setDate(d);
                    calendarRef.current?.gotoDate(d);
                    setPickerOpen(false);
                  }}
                  onClose={() => setPickerOpen(false)}
                />
                )}
              </div>
              <Button variant="ghost" size="icon-sm" aria-label="Période suivante" onClick={() => shift(1)}>
                <ChevronRightIcon />
              </Button>
            </div>

            <div style={{ display: "flex", gap: 2 }}>
              {(["day", "week", "month"] as CalendarMode[]).map((m) => (
                <PillButton key={m} active={mode === m} onClick={() => setMode(m)}>
                  {m === "day" ? "Jour" : m === "week" ? "Semaine" : "Mois"}
                </PillButton>
              ))}
            </div>

            <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 6 }}>
              <div style={{ position: "relative" }}>
                <button
                  type="button"
                  aria-label="Rechercher un invité"
                  onClick={() => setSearchOpen((o) => !o)}
                  style={{
                    width: 30,
                    height: 30,
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    borderRadius: "var(--r-sm)",
                    border: "none",
                    background: "transparent",
                    color: "var(--fg-3)",
                    cursor: "pointer",
                  }}
                >
                  <SearchIcon size={15} />
                </button>
                {searchOpen && (
                  <div style={{ position: "absolute", right: 0, top: 34, zIndex: 60, width: 320 }}>
                    <div
                      style={{
                        borderRadius: "var(--r-md)",
                        border: "1px solid var(--line)",
                        background: "var(--surface)",
                        boxShadow: "var(--shadow-2)",
                        padding: 10,
                      }}
                    >
                      <input
                        autoFocus
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") void runSearch();
                          if (e.key === "Escape") {
                            setSearchOpen(false);
                            setSearchResults(null);
                          }
                        }}
                        placeholder="Nom de l’invité…"
                        style={{
                          width: "100%",
                          height: 32,
                          padding: "0 10px",
                          borderRadius: "var(--r-sm)",
                          border: "1px solid var(--line)",
                          background: "var(--bg-2)",
                          color: "var(--fg)",
                          fontSize: 13,
                          outline: "none",
                        }}
                      />
                      <div style={{ marginTop: 8, maxHeight: 260, overflowY: "auto" }}>
                        {searching && <div style={{ fontSize: 12, color: "var(--fg-4)", padding: "4px 2px" }}>Recherche…</div>}
                        {searchResults?.length === 0 && !searching && (
                          <div style={{ fontSize: 12, color: "var(--fg-4)", padding: "4px 2px" }}>Aucun résultat.</div>
                        )}
                        {searchResults?.map((b) => {
                          const s = instantToBangkok(b.starts_at);
                          const loc = locations.find((l) => l.id === b.location_id);
                          return (
                            <button
                              key={b.id}
                              type="button"
                              onClick={() => navigateToBooking(b)}
                              style={{
                                display: "flex",
                                gap: 8,
                                width: "100%",
                                textAlign: "left",
                                padding: "6px 4px",
                                borderRadius: "var(--r-sm)",
                                border: "none",
                                background: "transparent",
                                color: "var(--fg-2)",
                                fontSize: 12,
                                cursor: "pointer",
                              }}
                            >
                              <span className="shop-dot" style={shopColorStyle(loc?.color ?? null) ?? undefined} aria-hidden="true" />
                              <span style={{ fontWeight: 500, color: "var(--fg)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                {b.guest_name}
                              </span>
                              <span style={{ marginLeft: "auto", fontVariantNumeric: "tabular-nums", flexShrink: 0 }}>
                                {loc?.name} · {shortDate(s.date)} {minutesToTime(s.minutes)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>
              <Button size="sm" onClick={() => setDrawer({ kind: "create", open: true, booking: null, prefill: { locationId: shopId, date, minutes: 540 }, group: null, reschedule: null })}>
                <PlusIcon /> New booking
              </Button>
            </div>
          </div>

          {/* ── Calendar ─────────────────────────────────────────────────────── */}
          <BookingCalendar
            ref={calendarRef}
            mode={mode}
            anchor={date}
            bookings={bookings}
            shopColor={shop.color}
            capacityLimit={capacityLimit}
            onPeriodChange={(from, to) => setFetchWindow({ from, to })}
            onSlotClick={(d, minutes) =>
              setDrawer({ kind: "create", open: true, booking: null, prefill: { locationId: shopId, date: d, minutes }, group: null, reschedule: null })
            }
            onBookingClick={(b) => setDrawer({ kind: "detail", open: true, booking: b, prefill: null, group: null, reschedule: null })}
            onGroupClick={(g) => setDrawer({ kind: "group", open: true, booking: null, prefill: null, group: g, reschedule: null })}
            onMonthDayClick={(d) => {
              setDate(d);
              setMode("day");
              calendarRef.current?.changeView("timeGridDay");
              calendarRef.current?.gotoDate(d);
            }}
            onEventDrop={(booking, newDate, newMinutes, revert) =>
              setDrawer({
                kind: "reschedule",
                open: true,
                booking,
                prefill: null,
                group: null,
                reschedule: {
                  from: {
                    date: instantToBangkok(booking.starts_at).date,
                    minutes: instantToBangkok(booking.starts_at).minutes,
                  },
                  to: { date: newDate, minutes: newMinutes },
                  revert,
                },
              })
            }
          />
          {loading && bookings.length === 0 && (
            <p style={{ fontSize: 12, color: "var(--fg-4)", padding: 8 }}>Chargement…</p>
          )}
        </>
      )}

      {tab === "list" && (
        <BookingsList
          locations={locations}
          initialDate={date}
          onOpenBooking={(b) => setDrawer({ kind: "detail", open: true, booking: b, prefill: null, group: null, reschedule: null })}
        />
      )}

      {tab === "overview" && (
        <BookingsOverview
          locations={locations}
          initialDate={date}
          onDrill={() => setTab("list")}
        />
      )}

      {tab === "settings" && (
        <BookingsSettings
          locations={locations}
          settings={settings}
          onSaved={(s) => setSettings(s)}
        />
      )}

      {/* ── Drawers & dialogs ───────────────────────────────────────────────── */}
      <BookingDrawer
        open={drawer.open && (drawer.kind === "create" || drawer.kind === "edit")}
        mode={drawer.kind === "edit" ? "edit" : "create"}
        shops={shopOptions}
        booking={drawer.booking}
        prefill={drawer.prefill}
        overlapSources={
          drawer.open && drawer.kind === "create" && drawer.prefill
            ? overlapSources(drawer.prefill.date)
            : drawer.open && drawer.kind === "edit" && drawer.booking
              ? overlapSources(instantToBangkok(drawer.booking.starts_at).date, drawer.booking.id)
              : []
        }
        capacityLimit={capacityLimit}
        onClose={() => setDrawer((d) => ({ ...d, open: false }))}
        onSaved={load}
      />

      <BookingDetailDrawer
        open={drawer.open && drawer.kind === "detail"}
        booking={drawer.booking}
        shop={drawer.booking ? locations.find((l) => l.id === drawer.booking!.location_id) : undefined}
        onClose={() => setDrawer((d) => ({ ...d, open: false }))}
        onEdit={(b) => setDrawer({ kind: "edit", open: true, booking: b, prefill: null, group: null, reschedule: null })}
        onSaved={load}
      />

      <GroupDrawer
        open={drawer.open && drawer.kind === "group"}
        date={drawer.group?.date ?? null}
        bookings={drawer.group?.bookings ?? []}
        shopName={shop.name}
        shopColor={shop.color}
        onClose={() => setDrawer((d) => ({ ...d, open: false }))}
        onOpenBooking={(b) => setDrawer({ kind: "detail", open: true, booking: b, prefill: null, group: null, reschedule: null })}
        onNewBooking={(minutes) =>
          setDrawer({ kind: "create", open: true, booking: null, prefill: { locationId: shopId, date: drawer.group?.date ?? date, minutes }, group: null, reschedule: null })
        }
      />

      <RescheduleDialog
        open={drawer.open && drawer.kind === "reschedule"}
        booking={drawer.booking}
        from={drawer.reschedule?.from ?? null}
        to={drawer.reschedule?.to ?? null}
        shopName={shop.name}
        onClose={() => {
          drawer.reschedule?.revert?.();
          setDrawer((d) => ({ ...d, open: false }));
        }}
        onConfirm={async () => {
          const r = drawer.reschedule;
          const b = drawer.booking;
          if (!r || !b) return;
          try {
            const res = await fetch(`/api/bookings/${b.id}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ date: r.to.date, start_time: minutesToTime(r.to.minutes), version: b.version }),
            });
            const json = (await res.json().catch(() => ({}))) as { error?: string };
            if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
            toast.success("Déplacement enregistré");
            setDrawer((d) => ({ ...d, open: false }));
            void load();
          } catch (err) {
            r.revert?.();
            toast.error(err instanceof Error ? err.message : "Échec du déplacement");
            setDrawer((d) => ({ ...d, open: false }));
          }
        }}
      />
    </div>
  );
}

function shortDate(d: string): string {
  return new Date(`${d}T12:00:00Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
}
function shortMonth(d: string): string {
  return new Date(`${d}T12:00:00Z`).toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
}
export function weekStart(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  const day = d.getUTCDay(); // 0 = Sunday
  const diff = day === 0 ? -6 : 1 - day;
  d.setUTCDate(d.getUTCDate() + diff);
  return d.toISOString().slice(0, 10);
}
function shiftDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
