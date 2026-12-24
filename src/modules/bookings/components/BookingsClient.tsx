"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarIcon, ChevronLeftIcon, ChevronRightIcon, PlusIcon, SearchIcon } from "lucide-react";
import { toast } from "sonner";
import { shopColorStyle } from "@/lib/shop-colors";
import {
  BookingCalendar,
  fmtDay,
  fmtDayLong,
  fmtMonth,
  periodFor,
  weekStart,
  type CalendarMode,
} from "@/modules/bookings/components/BookingCalendar";
import { BookingDrawer } from "@/modules/bookings/components/BookingDrawer";
import { BookingDetailDrawer } from "@/modules/bookings/components/BookingDetailDrawer";
import { GroupDrawer, RescheduleDialog } from "@/modules/bookings/components/BookingDialogs";
import { BookingsList } from "@/modules/bookings/components/BookingsList";
import { BookingsOverview } from "@/modules/bookings/components/BookingsOverview";
import { BookingsSettings } from "@/modules/bookings/components/BookingsSettings";
import { instantToBangkok, minutesToTime } from "@/modules/bookings/lib/time";
import type { CapacitySource } from "@/modules/bookings/lib/capacity";
import type { Booking, BookingSettings, BookingShop } from "@/modules/bookings/types";
import type { ShopOption } from "@/components/ui/filters/types";

type TabValue = "calendar" | "list" | "attention" | "overview" | "settings";

interface Props {
  locations: BookingShop[];
  initialDate: string;
  canManage: boolean;
}

const LAST_VIEW_KEY = "bookings:last-view";

/** Display order from the approved prototype. */
const RAIL_ORDER = ["ekkamai", "silom", "pattaya", "chiang-mai", "laguna", "karon", "samui", "phangan"];

const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

function shiftDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function BookingsClient({ locations, initialDate, canManage }: Props) {
  const orderedLocations = useMemoShops(locations);
  const [tab, setTab] = useState<TabValue>("calendar");
  const [shopId, setShopId] = useState(orderedLocations[0].id);
  const [mode, setMode] = useState<CalendarMode>("week");
  const [date, setDate] = useState(initialDate);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [settings, setSettings] = useState<BookingSettings[]>([]);
  const [loading, setLoading] = useState(true);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerMonth, setPickerMonth] = useState(initialDate);
  const seqRef = useRef(0);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<Booking[] | null>(null);
  const [searching, setSearching] = useState(false);
  const restoredRef = useRef(false);

  const [drawer, setDrawer] = useState<{
    kind: "create" | "edit" | "detail" | "group" | "reschedule";
    open: boolean;
    booking: Booking | null;
    prefill: { locationId: string; date: string; minutes: number } | null;
    group: { date: string; bookings: Booking[] } | null;
    reschedule: { from: { date: string; minutes: number }; to: { date: string; minutes: number } } | null;
  }>({ kind: "create", open: false, booking: null, prefill: null, group: null, reschedule: null });

  // Restore the last used shop/mode/date after mount (never during render —
  // reading localStorage server-side caused a hydration mismatch).
  useEffect(() => {
    if (restoredRef.current) return;
    restoredRef.current = true;
    try {
      const raw = localStorage.getItem(LAST_VIEW_KEY);
      if (!raw) return;
      const v = JSON.parse(raw) as { shopId?: string; mode?: CalendarMode; date?: string };
      if (v.shopId && orderedLocations.some((l) => l.id === v.shopId)) setShopId(v.shopId);
      if (v.mode && ["day", "week", "month"].includes(v.mode)) setMode(v.mode);
      if (v.date && /^\d{4}-\d{2}-\d{2}$/.test(v.date)) setDate(v.date);
    } catch {}
  }, [orderedLocations]);

  useEffect(() => {
    try {
      localStorage.setItem(LAST_VIEW_KEY, JSON.stringify({ shopId, mode, date }));
    } catch {}
  }, [shopId, mode, date]);

  const shop = orderedLocations.find((l) => l.id === shopId) ?? orderedLocations[0];
  const shopOptions: ShopOption[] = orderedLocations.map((l) => ({ id: l.id, name: l.name, color: l.color }));
  const capacityLimit = settings.find((s) => s.location_id === shopId)?.capacity_warning ?? null;

  const load = useCallback(async () => {
    const seq = ++seqRef.current;
    setLoading(true);
    try {
      const window = periodFor(mode, date);
      const params = new URLSearchParams({ from: window.from, to: window.to, location_id: shopId });
      const res = await fetch(`/api/bookings?${params}`);
      const json = (await res.json().catch(() => ({}))) as { bookings?: Booking[]; error?: string };
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      // Ignore stale responses (out-of-order completion when the shop/date
      // changes quickly — the older request would overwrite the newer one).
      if (seq !== seqRef.current) return;
      setBookings(json.bookings ?? []);
    } catch (err) {
      if (seq !== seqRef.current) return;
      toast.error(err instanceof Error ? err.message : "Could not load bookings");
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, [mode, date, shopId]);

  useEffect(() => {
    if (tab !== "calendar") return;
    void load();
  }, [load, tab]);

  useEffect(() => {
    if (tab !== "calendar") return;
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
          return { startMin: s.minutes, endMin: s.minutes + b.duration_minutes, partySize: b.party_size, status: b.status };
        }),
    [bookings],
  );

  async function runSearch() {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults(null);
      return;
    }
    setSearching(true);
    try {
      const params = new URLSearchParams({ from: shiftDays(initialDate, -30), to: shiftDays(initialDate, 90), q });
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
    setMode("day");
    setTab("calendar");
    setSearchOpen(false);
    setSearchResults(null);
    setSearchQuery("");
    setTimeout(() => setDrawer({ kind: "detail", open: true, booking: b, prefill: null, group: null, reschedule: null }), 250);
  }

  function openCreate(minutes = 540) {
    setDrawer({ kind: "create", open: true, booking: null, prefill: { locationId: shopId, date, minutes }, group: null, reschedule: null });
  }

  const rangeLabel = mode === "day" ? fmtDayLong(date) : mode === "week" ? `${fmtDay(weekStart(date))} – ${fmtDay(shiftDays(weekStart(date), 6))}` : fmtMonth(date);

  const tabs: { value: TabValue; label: string; badge?: number }[] = canManage
    ? [
        { value: "calendar", label: "Calendar" },
        { value: "list", label: "Bookings list" },
        { value: "attention", label: "Needs attention" },
        { value: "overview", label: "Overview" },
        { value: "settings", label: "Settings" },
      ]
    : [];

  return (
    <div>
      {/* Management tabs */}
      {canManage && (
        <div className="bk-tabs" role="tablist" aria-label="Bookings sections">
          {tabs.map((t) => (
            <button
              key={t.value}
              role="tab"
              aria-selected={tab === t.value}
              className="bk-tab"
              onClick={() => setTab(t.value)}
            >
              {t.label}
              {t.value === "attention" && false && <span className="bk-count">0</span>}
            </button>
          ))}
        </div>
      )}

      {tab === "calendar" && (
        <>
          {/* Shop rail — shops first */}
          <div className="bk-shoprail" role="tablist" aria-label="Shop">
            {orderedLocations.map((l) => (
              <button key={l.id} data-chosen={l.id === shopId} onClick={() => setShopId(l.id)} style={shopColorStyle(l.color) ?? undefined}>
                <span className="bk-dot" aria-hidden="true" />
                {l.name}
              </button>
            ))}
          </div>

          {/* Toolbar: date cluster left, mode + search + create right */}
          <div className="bk-toolbar">
            <div className="bk-cluster">
              <button className="bk-arrow-btn" aria-label="Previous period" onClick={() => setDate(shift(date, mode, -1))}>
                <ChevronLeftIcon size={14} />
              </button>
              <div style={{ position: "relative" }}>
                <button
                  className="bk-range-button"
                  aria-haspopup="dialog"
                  aria-expanded={pickerOpen}
                  onClick={() => {
                    setPickerMonth(date);
                    setPickerOpen((o) => !o);
                  }}
                >
                  <CalendarIcon size={14} aria-hidden="true" />
                  <strong>{rangeLabel}</strong>
                  <span className="bk-caret" aria-hidden="true">▾</span>
                </button>
                {pickerOpen && (
                  <DateMenu
                    month={pickerMonth}
                    selected={date}
                    mode={mode}
                    onMonth={(d) => setPickerMonth(d)}
                    onPick={(d) => {
                      setDate(d);
                      setPickerOpen(false);
                    }}
                    onToday={() => {
                      setDate(initialDate);
                      setPickerOpen(false);
                    }}
                    onClose={() => setPickerOpen(false)}
                  />
                )}
              </div>
              <button className="bk-arrow-btn" aria-label="Next period" onClick={() => setDate(shift(date, mode, 1))}>
                <ChevronRightIcon size={14} />
              </button>
            </div>

            <div className="bk-cluster" style={{ gap: 8, flexWrap: "nowrap" }}>
              <div className="bk-seg" role="group" aria-label="View">
                {(["day", "week", "month"] as CalendarMode[]).map((m) => (
                  <button key={m} data-selected={mode === m} onClick={() => setMode(m)}>
                    {m === "day" ? "Day" : m === "week" ? "Week" : "Month"}
                  </button>
                ))}
              </div>

              <div className={`bk-search${searchOpen ? "" : ""}`} data-expanded={searchOpen}>
                <button className="bk-search-icon" aria-label="Search guest" onClick={() => setSearchOpen((o) => !o)}>
                  <SearchIcon size={15} />
                </button>
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void runSearch();
                    if (e.key === "Escape") {
                      setSearchOpen(false);
                      setSearchResults(null);
                    }
                  }}
                  placeholder="Search guest"
                  aria-label="Search guest"
                />
                {searchResults !== null && searchOpen && (
                  <div className="bk-search-results" role="listbox">
                    {searching && <div className="bk-search-result">Searching…</div>}
                    {!searching && searchResults.length === 0 && (
                      <div className="bk-search-result">
                        <span className="name">No matches</span>
                      </div>
                    )}
                    {searchResults.map((b) => {
                      const s = instantToBangkok(b.starts_at);
                      const loc = orderedLocations.find((l) => l.id === b.location_id);
                      return (
                        <button key={b.id} className="bk-search-result" onClick={() => navigateToBooking(b)}>
                          <span className="name">
                            <span className="bk-dot" style={shopColorStyle(loc?.color ?? null) ?? undefined} aria-hidden="true" />
                            {b.guest_name}
                          </span>
                          <span className="sub">
                            {loc?.name} · {fmtDay(s.date)} {minutesToTime(s.minutes)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <button className="bk-btn primary" onClick={() => openCreate()}>
                <PlusIcon size={14} /> New booking
              </button>
            </div>
          </div>

          <BookingCalendar
            mode={mode}
            anchor={date}
            bookings={bookings}
            shopColor={shop.color}
            capacityLimit={capacityLimit}
            onNavigate={(d, m) => {
              setDate(d);
              setMode(m);
            }}
            onSlotClick={(d, minutes) =>
              setDrawer({ kind: "create", open: true, booking: null, prefill: { locationId: shopId, date: d, minutes }, group: null, reschedule: null })
            }
            onBookingClick={(b) => setDrawer({ kind: "detail", open: true, booking: b, prefill: null, group: null, reschedule: null })}
            onGroupClick={(g) => setDrawer({ kind: "group", open: true, booking: null, prefill: null, group: g, reschedule: null })}
            onEventDrop={(booking, newDate, newMinutes) =>
              setDrawer({
                kind: "reschedule",
                open: true,
                booking,
                prefill: null,
                group: null,
                reschedule: {
                  from: { date: instantToBangkok(booking.starts_at).date, minutes: instantToBangkok(booking.starts_at).minutes },
                  to: { date: newDate, minutes: newMinutes },
                },
              })
            }
          />
          {loading && bookings.length === 0 && <p style={{ fontSize: 12, color: "var(--fg-4)", padding: 8 }}>Loading…</p>}
        </>
      )}

      {tab === "list" && (
        <BookingsList
          locations={orderedLocations}
          initialDate={date}
          onOpenBooking={(b) => setDrawer({ kind: "detail", open: true, booking: b, prefill: null, group: null, reschedule: null })}
        />
      )}

      {tab === "attention" && (
        <div className="bk-panel">
          <div className="bk-empty">
            <h2>Nothing needs attention</h2>
            <p style={{ fontSize: 12.5 }}>
              Calendar sync, email delivery and review items will appear here once integrations are connected.
            </p>
          </div>
        </div>
      )}

      {tab === "overview" && <BookingsOverview locations={orderedLocations} initialDate={date} onDrill={() => setTab("list")} />}

      {tab === "settings" && <BookingsSettings locations={orderedLocations} settings={settings} onSaved={setSettings} />}

      {/* ── Drawers & dialogs ─────────────────────────────────────────────── */}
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
        shop={drawer.booking ? orderedLocations.find((l) => l.id === drawer.booking!.location_id) : undefined}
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
        capacityLimit={capacityLimit}
        onClose={() => setDrawer((d) => ({ ...d, open: false }))}
        onOpenBooking={(b) => setDrawer({ kind: "detail", open: true, booking: b, prefill: null, group: null, reschedule: null })}
        onNewBooking={(minutes) =>
          setDrawer({ kind: "create", open: true, booking: null, prefill: { locationId: shopId, date: drawer.group?.date ?? date, minutes }, group: null, reschedule: null })
        }
        onOpenDay={(d) => {
          setDate(d);
          setMode("day");
          setTab("calendar");
          setDrawer((prev) => ({ ...prev, open: false }));
        }}
      />

      <RescheduleDialog
        open={drawer.open && drawer.kind === "reschedule"}
        booking={drawer.booking}
        from={drawer.reschedule?.from ?? null}
        to={drawer.reschedule?.to ?? null}
        shopName={shop.name}
        onClose={() => setDrawer((d) => ({ ...d, open: false }))}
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
            toast.success("Schedule updated");
            setDrawer((d) => ({ ...d, open: false }));
            void load();
          } catch (err) {
            toast.error(err instanceof Error ? err.message : "Could not move the booking");
            setDrawer((d) => ({ ...d, open: false }));
          }
        }}
      />
    </div>
  );

  function shift(d: string, m: CalendarMode, dir: 1 | -1): string {
    if (m === "day") return shiftDays(d, dir);
    if (m === "week") return shiftDays(d, 7 * dir);
    const first = `${d.slice(0, 7)}-01`;
    const next = new Date(first);
    next.setUTCMonth(next.getUTCMonth() + dir);
    return next.toISOString().slice(0, 7) + "-01";
  }
}

/** Sort shops into the approved prototype order (unknown shops last). */
function useMemoShops(locations: BookingShop[]): BookingShop[] {
  const rank = (code: string | null) => {
    const i = code ? RAIL_ORDER.indexOf(code) : -1;
    return i === -1 ? RAIL_ORDER.length : i;
  };
  return [...locations].sort((a, b) => rank(a.code) - rank(b.code) || a.name.localeCompare(b.name));
}

/** Direct month picker (one click from the range button, V4). */
function DateMenu({
  month,
  selected,
  mode,
  onMonth,
  onPick,
  onToday,
  onClose,
}: {
  month: string;
  selected: string;
  mode: CalendarMode;
  onMonth: (d: string) => void;
  onPick: (d: string) => void;
  onToday: () => void;
  onClose: () => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function onDown(e: MouseEvent) {
      if (!wrapRef.current?.parentElement?.contains(e.target as Node)) onClose();
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const first = `${month.slice(0, 7)}-01`;
  const firstDow = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
  const gridStart = shiftDays(first, -firstDow);
  const cells = Array.from({ length: 42 }, (_, i) => shiftDays(gridStart, i));
  const title = new Date(`${first}T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric" });

  return (
    <div className="bk-date-menu" role="dialog" aria-label="Pick a date" ref={wrapRef}>
      <div className="bk-picker-head">
        <button aria-label="Previous month" onClick={() => onMonth(shiftDays(first, -1))}>
          <ChevronLeftIcon size={13} />
        </button>
        <strong>{title}</strong>
        <button aria-label="Next month" onClick={() => onMonth(shiftDays(first, 31))}>
          <ChevronRightIcon size={13} />
        </button>
      </div>
      <div className="bk-picker-grid">
        {WEEKDAYS.map((w) => (
          <span key={w} className="bk-picker-weekday">
            {w}
          </span>
        ))}
        {cells.map((d) => (
          <button
            key={d}
            className="bk-picker-day"
            data-outside={d.slice(0, 7) === month.slice(0, 7) ? undefined : "true"}
            data-selected={d === selected}
            data-today={d === today}
            onClick={() => onPick(d)}
          >
            {Number(d.slice(8, 10))}
          </button>
        ))}
      </div>
      <div className="bk-picker-foot">
        <button className="bk-btn ghost" style={{ minHeight: 26, fontSize: 11.5 }} onClick={onToday}>
          Today
        </button>
        <span style={{ fontSize: 10.5, color: "var(--fg-4)", alignSelf: "center" }}>
          {mode === "week" ? "Picks the week" : mode === "month" ? "Picks the month" : "Picks the day"}
        </span>
      </div>
    </div>
  );
}
