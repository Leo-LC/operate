"use client";

import { useMemo } from "react";
import { instantToBangkok } from "@/modules/bookings/lib/time";
import type { Booking, BookingShop } from "@/modules/bookings/types";
import { shopColorStyle } from "@/lib/shop-colors";

/** Visible day window (matches shop hours 07:00–21:30, extended display to 22:00). */
export const DAY_START_MIN = 7 * 60;
export const DAY_END_MIN = 22 * 60;
export const HOUR_HEIGHT = 64; // px per hour

const GRID_MINUTES = DAY_END_MIN - DAY_START_MIN;

interface Props {
  shops: BookingShop[];
  bookings: Booking[];
  date: string;
  /** Minutes-of-day "now" when `date` is today (Bangkok), else null. */
  nowMinutes: number | null;
  canEdit: boolean;
  onEmptyClick: (shopId: string, minutes: number) => void;
  onBookingClick: (booking: Booking) => void;
}

/**
 * Day calendar — one column per shop (all-shops overview) or a single wide
 * column. Blocks paint with the shop pigment via `--shop-color`.
 */
export function DayCalendar({
  shops,
  bookings,
  date,
  nowMinutes,
  canEdit,
  onEmptyClick,
  onBookingClick,
}: Props) {
  const hours = useMemo(() => {
    const out: number[] = [];
    for (let m = DAY_START_MIN; m <= DAY_END_MIN; m += 60) out.push(m);
    return out;
  }, []);

  const byShop = useMemo(() => {
    const map = new Map<string, Booking[]>();
    for (const shop of shops) map.set(shop.id, []);
    for (const b of bookings) {
      if (instantToBangkok(b.starts_at).date !== date) continue;
      const list = map.get(b.location_id);
      if (list) list.push(b);
    }
    return map;
  }, [shops, bookings, date]);

  return (
    <div
      style={{
        border: "1px solid var(--line)",
        borderRadius: "var(--r-lg)",
        background: "var(--surface)",
        overflow: "hidden",
      }}
    >
      {/* Header row: shop names + daily totals */}
      <div style={{ display: "flex", borderBottom: "1px solid var(--line)" }}>
        <div style={{ width: 52, flexShrink: 0 }} />
        {shops.map((shop) => {
          const list = byShop.get(shop.id) ?? [];
          const guests = list
            .filter((b) => b.status === "confirmed")
            .reduce((sum, b) => sum + b.party_size, 0);
          return (
            <div
              key={shop.id}
              style={{
                flex: "1 1 0",
                minWidth: 128,
                padding: "var(--s-2) var(--s-3)",
                display: "flex",
                alignItems: "center",
                gap: 6,
                borderLeft: "1px solid var(--line)",
              }}
            >
              <span className="shop-dot" style={shopColorStyle(shop.color) ?? undefined} aria-hidden="true" />
              <span style={{ fontSize: 12, fontWeight: 500, color: "var(--fg)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {shop.name}
              </span>
              <span style={{ fontSize: 11, color: "var(--fg-4)", marginLeft: "auto", whiteSpace: "nowrap" }}>
                {guests} p.
              </span>
            </div>
          );
        })}
      </div>

      {/* Scrollable grid */}
      <div style={{ maxHeight: 620, overflowY: "auto" }}>
        <div style={{ display: "flex", position: "relative" }}>
          {/* Time gutter */}
          <div style={{ width: 52, flexShrink: 0, position: "relative" }}>
            {hours.map((m) => (
              <span
                key={m}
                style={{
                  position: "absolute",
                  top: ((m - DAY_START_MIN) * HOUR_HEIGHT) / 60 - 7,
                  left: 8,
                  fontSize: 10.5,
                  color: "var(--fg-4)",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {String(Math.floor(m / 60)).padStart(2, "0")}:00
              </span>
            ))}
          </div>

          {/* Shop columns */}
          {shops.map((shop, idx) => {
            const list = byShop.get(shop.id) ?? [];
            return (
              <div
                key={shop.id}
                onClick={
                  canEdit
                    ? (e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        const raw = DAY_START_MIN + ((e.clientY - rect.top) / HOUR_HEIGHT) * 60;
                        const clamped = Math.min(Math.max(raw, DAY_START_MIN), DAY_END_MIN - 30);
                        onEmptyClick(shop.id, Math.round(clamped / 15) * 15);
                      }
                    : undefined
                }
                style={{
                  flex: "1 1 0",
                  minWidth: 128,
                  position: "relative",
                  borderLeft: idx === 0 ? "none" : "1px solid var(--line)",
                  cursor: canEdit ? "copy" : "default",
                  height: (GRID_MINUTES * HOUR_HEIGHT) / 60,
                  background:
                    "repeating-linear-gradient(to bottom, var(--line) 0, var(--line) 1px, transparent 1px, transparent " +
                    `${HOUR_HEIGHT}px)`,
                }}
              >
                {/* Now line */}
                {nowMinutes !== null && nowMinutes >= DAY_START_MIN && nowMinutes <= DAY_END_MIN && (
                  <div
                    style={{
                      position: "absolute",
                      left: 0,
                      right: 0,
                      top: ((nowMinutes - DAY_START_MIN) * HOUR_HEIGHT) / 60,
                      borderTop: "2px solid var(--bad)",
                      opacity: 0.6,
                      pointerEvents: "none",
                      zIndex: 2,
                    }}
                  />
                )}
                {list.map((b) => (
                  <BookingBlock key={b.id} booking={b} shop={shop} onBookingClick={onBookingClick} />
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function BookingBlock({
  booking,
  shop,
  onBookingClick,
}: {
  booking: Booking;
  shop: BookingShop;
  onBookingClick: (b: Booking) => void;
}) {
  const start = instantToBangkok(booking.starts_at);
  const startMin = start.minutes;
  const duration = booking.duration_minutes;
  const cancelled = booking.status === "cancelled";
  const top = ((Math.max(startMin, DAY_START_MIN) - DAY_START_MIN) * HOUR_HEIGHT) / 60;
  const height = Math.max(((Math.min(startMin + duration, DAY_END_MIN) - Math.max(startMin, DAY_START_MIN)) * HOUR_HEIGHT) / 60, 24);
  const hh = String(Math.floor(startMin / 60)).padStart(2, "0");
  const mm = String(startMin % 60).padStart(2, "0");
  const compact = height < 44;

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onBookingClick(booking);
      }}
      title={`${shop.name} · ${hh}:${mm} · ${booking.guest_name}${booking.guest_email ? "" : " · sans email"}`}
      style={{
        position: "absolute",
        left: 4,
        right: 6,
        top,
        height,
        minHeight: 24,
        textAlign: "left",
        borderRadius: "var(--r-sm)",
        border: "none",
        borderLeft: `3px solid var(--shop-color)`,
        background: "color-mix(in srgb, var(--shop-color) 14%, var(--surface))",
        ...(shopColorStyle(shop.color) ?? {}),
        padding: compact ? "2px 8px" : "4px 8px",
        cursor: "pointer",
        overflow: "hidden",
        opacity: cancelled ? 0.45 : 1,
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        gap: 1,
      }}
    >
      <span
        style={{
          fontSize: 10.5,
          fontWeight: 500,
          color: "var(--fg-2)",
          fontVariantNumeric: "tabular-nums",
          whiteSpace: "nowrap",
          textDecoration: cancelled ? "line-through" : "none",
        }}
      >
        {hh}:{mm} · {booking.party_size} p.
      </span>
      <span
        style={{
          fontSize: 12,
          fontWeight: 500,
          color: "var(--fg)",
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
          textDecoration: cancelled ? "line-through" : "none",
        }}
      >
        {booking.guest_name}
      </span>
      {!compact && !cancelled && !booking.guest_email && (
        <span style={{ fontSize: 10, color: "var(--warn)", whiteSpace: "nowrap" }}>● sans email</span>
      )}
    </button>
  );
}
