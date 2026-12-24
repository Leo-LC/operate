"use client";

import { useMemo, useRef, useState } from "react";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { instantToBangkok, minutesToTime } from "@/modules/bookings/lib/time";
import { assignLanes, connectedGroups } from "@/modules/bookings/lib/groups";
import type { Booking } from "@/modules/bookings/types";
import type { ShopColorKey } from "@/lib/shop-colors";

/** Fixed window (V4): 09:00–21:00 Bangkok, end-exclusive, 72px per hour. */
export const CAL_START = 540;
export const CAL_END = 1260;
export const PX_PER_MIN = 1.2;

export type CalendarMode = "day" | "week" | "month";

interface Props {
  mode: CalendarMode;
  /** Anchor date (YYYY-MM-DD) — the day itself, the week's Monday, or the month. */
  anchor: string;
  bookings: Booking[];
  shopColor: ShopColorKey | null;
  /** Configured indicative peak limit (null = unknown), for month cells. */
  capacityLimit: number | null;
  onNavigate: (date: string, mode: CalendarMode) => void;
  onSlotClick: (date: string, minutes: number) => void;
  onBookingClick: (booking: Booking) => void;
  onGroupClick: (group: { date: string; bookings: Booking[] }) => void;
  onEventDrop: (booking: Booking, newDate: string, newMinutes: number) => void;
}

const DAY_MS = 86400000;

function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  const d = new Date(`${from}T00:00:00Z`);
  while (d.toISOString().slice(0, 10) <= to) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

export function weekStart(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
  return addDays(date, -dow);
}

const fmtDay = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
export const fmtDayLong = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
export const fmtMonth = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
export { fmtDay };

function bangkokToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/** Visible fetch window for a mode/anchor (parent derives it, no callback). */
export function periodFor(mode: CalendarMode, anchor: string): { from: string; to: string } {
  if (mode === "day") return { from: anchor, to: anchor };
  if (mode === "month") {
    const first = `${anchor.slice(0, 7)}-01`;
    const last = new Date(new Date(`${first}T00:00:00Z`).setUTCMonth(new Date(first).getUTCMonth() + 1) - DAY_MS)
      .toISOString()
      .slice(0, 10);
    return { from: first, to: last };
  }
  const monday = weekStart(anchor);
  return { from: monday, to: addDays(monday, 6) };
}

function shiftPeriod(anchor: string, mode: CalendarMode, dir: 1 | -1): string {
  if (mode === "day") return addDays(anchor, dir);
  if (mode === "week") return addDays(anchor, 7 * dir);
  const d = new Date(`${anchor.slice(0, 7)}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + dir);
  return d.toISOString().slice(0, 10);
}

function toSource(b: Booking) {
  const s = instantToBangkok(b.starts_at);
  return { id: b.id, startMin: s.minutes, endMin: s.minutes + b.duration_minutes, partySize: b.party_size, status: b.status };
}

/**
 * The booking calendar, transcribed from the Operate prototype: a CSS grid
 * with a sticky time axis, per-day lanes (72px/hour), absolutely positioned
 * 30-minute cards, hover preview with proposed time, now line and compact
 * group blocks (3+ connected confirmed bookings).
 */
export function BookingCalendar({
  mode,
  anchor,
  bookings,
  shopColor,
  capacityLimit,
  onNavigate,
  onSlotClick,
  onBookingClick,
  onGroupClick,
  onEventDrop,
}: Props) {
  const today = bangkokToday();
  const dragRef = useRef<Booking | null>(null);
  const [hover, setHover] = useState<{ lane: string; top: number; minutes: number } | null>(null);

  const columns = useMemo(() => {
    const period = periodFor(mode, anchor);
    return daysBetween(period.from, period.to);
  }, [mode, anchor]);

  const byDay = useMemo(() => {
    const map = new Map<string, Booking[]>();
    for (const b of bookings) {
      const day = instantToBangkok(b.starts_at).date;
      const list = map.get(day) ?? [];
      list.push(b);
      map.set(day, list);
    }
    return map;
  }, [bookings]);

  const nowMin = useMemo(() => {
    if (mode === "month") return null;
    const period = periodFor(mode, anchor);
    if (today < period.from || today > period.to) return null;
    const n = new Date(Date.now() + 7 * 3600_000);
    return n.getUTCHours() * 60 + n.getUTCMinutes();
  }, [mode, anchor, today]);

  function minuteFromY(y: number): number {
    const raw = CAL_START + y / PX_PER_MIN;
    const snapped = Math.round(raw / 15) * 15;
    return Math.min(Math.max(snapped, CAL_START), 1230); // latest start 20:30
  }

  /* ── Month view ─────────────────────────────────────────────────────── */
  if (mode === "month") {
    const first = `${anchor.slice(0, 7)}-01`;
    const firstDow = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
    const gridStart = addDays(first, -firstDow);
    const lastDay = new Date(new Date(`${first}T00:00:00Z`).setUTCMonth(new Date(first).getUTCMonth() + 1) - DAY_MS)
      .toISOString()
      .slice(0, 10);
    const trailing = (7 - (daysBetween(gridStart, lastDay).length % 7)) % 7;
    const cells = daysBetween(gridStart, addDays(lastDay, trailing));
    const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    return (
      <div className="bk-schedule-panel">
        <div className="bk-calwrap">
          <div className="bk-month-grid">
            {weekdays.map((w, i) => (
              <div key={w} className="bk-month-head" style={{ position: "relative" }}>
                {i === 0 && (
                  <button
                    className="bk-period-arrow"
                    style={{ left: 6 }}
                    aria-label="Previous month"
                    onClick={() => onNavigate(shiftPeriod(anchor, "month", -1), "month")}
                  >
                    <ChevronLeftIcon size={13} />
                  </button>
                )}
                <span style={{ marginLeft: i === 0 ? 24 : 0 }}>{w}</span>
                {i === 6 && (
                  <button
                    className="bk-period-arrow"
                    style={{ right: 6 }}
                    aria-label="Next month"
                    onClick={() => onNavigate(shiftPeriod(anchor, "month", 1), "month")}
                  >
                    <ChevronRightIcon size={13} />
                  </button>
                )}
              </div>
            ))}
            {cells.map((d) => {
              const dayBookings = (byDay.get(d) ?? []).filter((b) => b.status === "confirmed");
              const guests = dayBookings.reduce((s, b) => s + b.party_size, 0);
              const sources = dayBookings.map(toSource);
              const peak = connectedGroups(sources).reduce((max, g) => Math.max(max, g.peakGuests), 0);
              return (
                <button
                  key={d}
                  className="bk-month-cell"
                  data-today={d === today}
                  data-selected={d === anchor}
                  data-out={d.slice(0, 7) === anchor.slice(0, 7) ? undefined : "true"}
                  onClick={() => onNavigate(d, "day")}
                >
                  <strong>{Number(d.slice(8, 10))}</strong>
                  {dayBookings.length > 0 ? (
                    <>
                      <span className="bk-month-none">
                        {dayBookings.length} bk · {guests} guests
                      </span>
                      <span className="bk-month-none" data-warning={capacityLimit !== null && peak > capacityLimit} style={capacityLimit !== null && peak > capacityLimit ? { color: "var(--warn)" } : undefined}>
                        peak {peak}
                      </span>
                    </>
                  ) : (
                    <span className="bk-month-none">No bookings</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  /* ── Day / Week grid ────────────────────────────────────────────────── */
  const cols = mode === "day" ? 1 : 7;
  const gridStyle = {
    display: "grid",
    gridTemplateColumns: mode === "day" ? "58px minmax(0, 1fr)" : `58px repeat(${cols}, minmax(140px, 1fr))`,
    minWidth: mode === "day" ? 0 : `calc(58px + ${cols} * 140px)`,
  } as const;
  return (
    <div className="bk-schedule-panel">
      <div className="bk-calwrap">
        {/* Header row (sticky) — same column template as the body row */}
        <div style={{ ...gridStyle, position: "sticky", top: 0, zIndex: 3 }}>
          {/* Axis head with previous arrow (grid-edge navigation) */}
          <div className="bk-calhead axis-head">
            <button
              className="bk-period-arrow"
              style={{ position: "static", width: 24, height: 24 }}
              aria-label="Previous period"
              onClick={() => onNavigate(shiftPeriod(anchor, mode, -1), mode)}
            >
              <ChevronLeftIcon size={13} />
            </button>
          </div>

          {/* Day headers with counts; next arrow in the last corner */}
          {columns.map((d, i) => {
            const list = (byDay.get(d) ?? []).filter((b) => b.status === "confirmed");
            const guests = list.reduce((s, b) => s + b.party_size, 0);
            return (
              <div key={d} className="bk-calhead" data-today={d === today} style={i === columns.length - 1 ? { position: "relative" } : undefined}>
                <button className="bk-date-link" onClick={() => mode === "week" && onNavigate(d, "day")}>
                  {fmtDay(d)}
                </button>
                <span className="bk-sub">
                  {list.length} bk · {guests} guests
                </span>
                {i === columns.length - 1 && (
                  <button
                    className="bk-period-arrow"
                    style={{ position: "absolute", right: 6, top: 11 }}
                    aria-label="Next period"
                    onClick={() => onNavigate(shiftPeriod(anchor, mode, 1), mode)}
                  >
                    <ChevronRightIcon size={13} />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* Body row: time axis + lanes */}
        <div style={gridStyle}>
          {/* Time axis — 25 boundary labels from 09:00 to 21:00 */}
          <div className="bk-timeaxis">
            {Array.from({ length: 25 }, (_, i) => {
              const m = CAL_START + i * 30;
              // First/last labels shift inward so neither is clipped by the
              // sticky header or the scroll edge (blueprint: 09:00 must stay
              // fully visible, 21:00 fully visible at the bottom).
              const transform = i === 0 ? "translateY(-2px)" : i === 24 ? "translateY(-100%)" : "translateY(-50%)";
              return (
                <span key={m} className="bk-timelabel" style={{ top: (m - CAL_START) * PX_PER_MIN, transform }}>
                  {minutesToTime(m)}
                </span>
              );
            })}
          </div>

          {/* Lanes */}
          {columns.map((d) => {
            const dayBookings = byDay.get(d) ?? [];
            const groups = connectedGroups(dayBookings.map(toSource));
            const compact = new Set<string>();
            for (const g of groups) {
              if (g.confirmedCount >= 3) for (const b of g.bookings) compact.add(b.id);
            }
            const lanes = assignLanes(dayBookings.map(toSource));
            const nowHere = nowMin !== null && d === today && nowMin >= CAL_START && nowMin <= CAL_END;
            return (
              <div
                key={d}
                className="bk-lane"
                onMouseMove={(e) => {
                  if (dragRef.current) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const m = minuteFromY(e.clientY - rect.top);
                  setHover({ lane: d, top: (m - CAL_START) * PX_PER_MIN, minutes: m });
                }}
                onMouseLeave={() => setHover(null)}
                onClick={(e) => {
                  if (dragRef.current) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  onSlotClick(d, minuteFromY(e.clientY - rect.top));
                }}
                onDragOver={(e) => {
                  if (!dragRef.current) return;
                  e.preventDefault();
                  const rect = e.currentTarget.getBoundingClientRect();
                  const m = minuteFromY(e.clientY - rect.top);
                  setHover({ lane: d, top: (m - CAL_START) * PX_PER_MIN, minutes: m });
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const rect = e.currentTarget.getBoundingClientRect();
                  const b = dragRef.current;
                  dragRef.current = null;
                  setHover(null);
                  if (!b) return;
                  onEventDrop(b, d, minuteFromY(e.clientY - rect.top));
                }}
              >
                {hover?.lane === d && (
                  <div className="bk-hover-slot" style={{ display: "flex", top: hover.top, height: 30 * PX_PER_MIN }}>
                    + New booking · {minutesToTime(hover.minutes)}
                  </div>
                )}
                {nowHere && <div className="bk-nowline" style={{ top: (nowMin! - CAL_START) * PX_PER_MIN }} />}

                {/* Compact group blocks (3+ connected confirmed bookings) */}
                {groups.map((g) =>
                  g.confirmedCount < 3 ? null : (
                    <button
                      key={`g:${d}:${g.startMin}`}
                      className="bk-event bk-group-event"
                      style={{
                        top: (g.startMin - CAL_START) * PX_PER_MIN,
                        height: (g.endMin - g.startMin) * PX_PER_MIN,
                        left: 2,
                        right: 2,
                        ["--shop-color" as string]: shopColor ? `var(--shop-c-${shopColor})` : undefined,
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        onGroupClick({ date: d, bookings: g.bookings.map((s) => bookings.find((b) => b.id === s.id)!).filter(Boolean) });
                      }}
                    >
                      <span className="bk-event-name">{g.confirmedCount} bookings ›</span>
                      <span className="bk-group-peak" data-warning={capacityLimit !== null && g.peakGuests > capacityLimit}>
                        Peak {g.peakGuests} guests
                      </span>
                    </button>
                  ),
                )}

                {/* Individual cards */}
                {dayBookings.map((b) => {
                  if (b.status === "confirmed" && compact.has(b.id)) return null;
                  const lane = lanes.get(b.id);
                  if (!lane) return null;
                  const start = instantToBangkok(b.starts_at);
                  const width = 100 / lane.laneTotal;
                  return (
                    <button
                      key={b.id}
                      className="bk-event"
                      draggable
                      data-cancelled={b.status === "cancelled"}
                      onDragStart={() => {
                        dragRef.current = b;
                      }}
                      onDragEnd={() => {
                        dragRef.current = null;
                        setHover(null);
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        onBookingClick(b);
                      }}
                      style={{
                        top: (start.minutes - CAL_START) * PX_PER_MIN,
                        height: Math.max(b.duration_minutes * PX_PER_MIN, 18),
                        left: `calc(2px + ${lane.lane * width}%)`,
                        width: `calc(${width}% - 6px)`,
                        ["--shop-color" as string]: shopColor ? `var(--shop-c-${shopColor})` : undefined,
                      }}
                      title={`${b.guest_name} · ${minutesToTime(start.minutes)} · ${b.party_size} guests`}
                    >
                      <span className="bk-event-name">{b.guest_name}</span>
                      <span className="bk-event-meta">
                        {minutesToTime(start.minutes)} · {b.party_size} guests
                      </span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}