"use client";

import { forwardRef, useImperativeHandle, useMemo, useRef } from "react";
import FullCalendar from "@fullcalendar/react";
import timeGridPlugin from "@fullcalendar/timegrid";
import dayGridPlugin from "@fullcalendar/daygrid";
import interactionPlugin from "@fullcalendar/interaction";
import type { EventClickArg, EventDropArg } from "@fullcalendar/core";
import { instantToBangkok, minutesToTime } from "@/modules/bookings/lib/time";
import { connectedGroups, type BookingLike } from "@/modules/bookings/lib/groups";
import type { Booking } from "@/modules/bookings/types";
import { shopColorStyle, type ShopColorKey } from "@/lib/shop-colors";

/** Fixed window (V4): 09:00–21:00 Bangkok, end-exclusive, 24 equal half-hours. */
export const DAY_START_MIN = 9 * 60;
export const DAY_END_MIN = 21 * 60;

export type CalendarMode = "day" | "week" | "month";

/** Minimal imperative handle over the FullCalendar instance. */
export interface CalendarHandle {
  gotoDate(date: string): void;
  changeView(view: string): void;
}

interface GroupProps {
  bookings: Booking[];
  countLabel: string;
  peakLabel: string;
}

interface Props {
  mode: CalendarMode;
  anchor: string;
  bookings: Booking[];
  shopColor: ShopColorKey | null;
  /** Configured indicative peak limit (null = unknown) for month cells. */
  capacityLimit: number | null;
  onPeriodChange: (start: string, end: string) => void;
  onSlotClick: (date: string, minutes: number) => void;
  onBookingClick: (booking: Booking) => void;
  onGroupClick: (group: { date: string; bookings: Booking[] }) => void;
  onMonthDayClick: (date: string) => void;
  onEventDrop: (booking: Booking, newDate: string, newMinutes: number, revert: () => void) => void;
}

interface CalendarEvent {
  id: string;
  start: string;
  end: string;
  extendedProps: { booking?: Booking; group?: GroupProps };
}

function iso(date: string, minutes: number): string {
  const hh = String(Math.floor(minutes / 60)).padStart(2, "0");
  const mm = String(minutes % 60).padStart(2, "0");
  return `${date}T${hh}:${mm}:00+07:00`;
}

function bangkokDateOf(d: Date): string {
  return new Date(d.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
}

/**
 * FullCalendar wrapper, one shop at a time (V4). Native bookings are fixed
 * 30-minute events; connected groups of 3+ confirmed bookings compact into a
 * single block that opens the group drawer (B20). Overlaps are normal.
 */
export const BookingCalendar = forwardRef<CalendarHandle, Props>(function BookingCalendar(
  {
    mode,
    anchor,
    bookings,
    shopColor,
    capacityLimit,
    onPeriodChange,
    onSlotClick,
    onBookingClick,
    onGroupClick,
    onMonthDayClick,
    onEventDrop,
  },
  ref,
) {
  const calendarRef = useRef<FullCalendar>(null);
  useImperativeHandle(ref, () => ({
    gotoDate(date: string) {
      calendarRef.current?.getApi().gotoDate(date);
    },
    changeView(view: string) {
      calendarRef.current?.getApi().changeView(view);
    },
  }));
  const events = useMemo<CalendarEvent[]>(() => {
    if (mode === "month") return []; // month cells show counts, not cards
    const byDay = new Map<string, Booking[]>();
    const byId = new Map<string, Booking>();
    for (const b of bookings) {
      byId.set(b.id, b);
      const day = instantToBangkok(b.starts_at).date;
      const list = byDay.get(day) ?? [];
      list.push(b);
      byDay.set(day, list);
    }
    const out: CalendarEvent[] = [];
    for (const [day, dayBookings] of Array.from(byDay.entries())) {
      const daySources = dayBookings.map(
        (b): BookingLike => {
          const s = instantToBangkok(b.starts_at);
          return {
            id: b.id,
            startMin: s.minutes,
            endMin: s.minutes + b.duration_minutes,
            partySize: b.party_size,
            status: b.status,
          };
        },
      );
      const compactIds = new Set<string>();
      for (const g of connectedGroups(daySources)) {
        if (g.confirmedCount < 3) continue;
        out.push({
          id: `group:${day}:${g.startMin}`,
          start: iso(day, g.startMin),
          end: iso(day, g.endMin),
          extendedProps: {
            group: {
              bookings: g.bookings.map((b) => byId.get(b.id)!).filter(Boolean),
              countLabel: `${g.confirmedCount} bookings`,
              peakLabel: `${g.peakGuests} inv. simult.`,
            },
          },
        });
        for (const b of g.bookings) compactIds.add(b.id);
      }
      for (const b of dayBookings) {
        if (compactIds.has(b.id) && b.status === "confirmed") continue;
        const start = instantToBangkok(b.starts_at);
        out.push({
          id: b.id,
          start: iso(day, start.minutes),
          end: iso(day, start.minutes + b.duration_minutes),
          extendedProps: { booking: b },
        });
      }
    }
    return out;
  }, [mode, bookings]);

  return (
    <div className="bk-calendar" style={{ flex: 1, minWidth: 0 }}>
      <FullCalendar
        ref={calendarRef}
        plugins={[timeGridPlugin, dayGridPlugin, interactionPlugin]}
        initialView={mode === "day" ? "timeGridDay" : mode === "week" ? "timeGridWeek" : "dayGridMonth"}
        initialDate={anchor}
        headerToolbar={false}
        footerToolbar={false}
        firstDay={1}
        timeZone="Asia/Bangkok"
        height="auto"
        expandRows
        slotMinTime="09:00:00"
        slotMaxTime="21:00:00"
        slotDuration="00:30:00"
        slotLabelInterval="00:30:00"
        slotLabelFormat={{ hour: "2-digit", minute: "2-digit", hour12: false, meridiem: false }}
        snapDuration="00:15:00"
        allDaySlot={false}
        slotEventOverlap={false}
        editable
        eventResizableFromStart={false}
        eventDurationEditable={false}
        events={events}
        dateClick={(info) => {
          if (mode === "month") onMonthDayClick(bangkokDateOf(info.date));
          else {
            const minutes = info.date.getHours() * 60 + info.date.getMinutes();
            // FullCalendar runs with timeZone=Asia/Bangkok: the clicked Date is
            // already local Bangkok wall time in its UTC fields when
            // timeZone is set. Read it defensively both ways.
            const minutesUtc = info.date.getUTCHours() * 60 + info.date.getUTCMinutes();
            const snapped = Math.round((minutesUtc % 60) / 15) * 15;
            const clean = Math.floor(minutesUtc / 60) * 60 + snapped;
            onSlotClick(bangkokDateOf(info.date), clampMinutes(minutes === minutesUtc ? clean : minutes));
          }
        }}
        eventClick={(info: EventClickArg) => {
          const props = info.event.extendedProps as { booking?: Booking; group?: GroupProps };
          if (props.booking) onBookingClick(props.booking);
          else if (props.group) {
            const day = instantToBangkok(props.group.bookings[0].starts_at).date;
            onGroupClick({ date: day, bookings: props.group.bookings });
          }
        }}
        eventDrop={(info: EventDropArg) => {
          const booking = (info.event.extendedProps as { booking?: Booking }).booking;
          if (!booking) {
            info.revert();
            return;
          }
          const start = info.event.start!;
          const date = bangkokDateOf(start);
          const minutes = start.getUTCHours() * 60 + start.getUTCMinutes();
          onEventDrop(booking, date, minutes, info.revert);
        }}
        datesSet={(arg) => {
          const start = bangkokDateOf(arg.start);
          const end = bangkokDateOf(new Date(arg.end.getTime() - 86400000));
          onPeriodChange(start, end);
        }}
        dayCellContent={mode === "month" ? (arg) => monthCellContent(arg.date, bookings, capacityLimit) : undefined}
        eventContent={(arg) => {
          const props = arg.event.extendedProps as { booking?: Booking; group?: GroupProps };
          if (props.booking) {
            const b = props.booking;
            const start = instantToBangkok(b.starts_at);
            return (
              <div
                className="bk-event"
                data-cancelled={b.status === "cancelled"}
                style={shopColorStyle(shopColor) ?? undefined}
              >
                <div className="bk-event-time">
                  {minutesToTime(start.minutes)} · {b.party_size} p.
                </div>
                <div className="bk-event-name">{b.guest_name}</div>
              </div>
            );
          }
          const group = props.group!;
          return (
            <div className="bk-event bk-event-group" style={shopColorStyle(shopColor) ?? undefined}>
              <div className="bk-event-time">{group.countLabel}</div>
              <div className="bk-event-name">{group.peakLabel}</div>
            </div>
          );
        }}
      />
      {/* Terminal 21:00 label — slotMaxTime is exclusive in FullCalendar. */}
      {mode !== "month" && (
        <div className="bk-terminal-label">
          <div className="bk-terminal-spacer" />
          <div className="bk-terminal-text">21:00</div>
        </div>
      )}
    </div>
  );
});

function clampMinutes(m: number): number {
  return Math.min(Math.max(m, DAY_START_MIN), DAY_END_MIN - 30);
}

function monthCellContent(date: Date, bookings: Booking[], limit: number | null) {
  const day = bangkokDateOf(date);
  const confirmed = bookings.filter(
    (b) => instantToBangkok(b.starts_at).date === day && b.status === "confirmed",
  );
  const sources = confirmed.map(
    (b): BookingLike => {
      const s = instantToBangkok(b.starts_at);
      return {
        id: b.id,
        startMin: s.minutes,
        endMin: s.minutes + b.duration_minutes,
        partySize: b.party_size,
        status: b.status,
      };
    },
  );
  const groups = connectedGroups(sources);
  const peak = groups.reduce((max, g) => Math.max(max, g.peakGuests), 0);
  const guests = confirmed.reduce((s, b) => s + b.party_size, 0);
  return (
    <div className="bk-month-cell" data-above={limit !== null && peak > limit}>
      <div>
        <span className="bk-month-count">{confirmed.length} résa</span> · {guests} inv.
      </div>
      <div className="bk-month-peak">pic {peak}</div>
    </div>
  );
}
