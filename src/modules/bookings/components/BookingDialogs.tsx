"use client";

import { Modal } from "@/components/ui/modal";
import { minutesToTime, instantToBangkok } from "@/modules/bookings/lib/time";
import type { Booking } from "@/modules/bookings/types";
import { shopColorStyle, type ShopColorKey } from "@/lib/shop-colors";

/** B20 — overlapping reservations: inspect each booking independently. */
export function GroupDrawer({
  open,
  date,
  bookings,
  shopName,
  shopColor,
  capacityLimit,
  onClose,
  onOpenBooking,
  onNewBooking,
  onOpenDay,
}: {
  open: boolean;
  date: string | null;
  bookings: Booking[];
  shopName: string;
  shopColor: ShopColorKey | null;
  capacityLimit: number | null;
  onClose: () => void;
  onOpenBooking: (b: Booking) => void;
  onNewBooking: (minutes: number) => void;
  onOpenDay: (date: string) => void;
}) {
  const sorted = [...bookings].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const startMinutes = sorted.length > 0 ? instantToBangkok(sorted[0].starts_at).minutes : 0;
  const endMinutes =
    sorted.length > 0
      ? Math.max(...sorted.map((b) => instantToBangkok(b.starts_at).minutes + b.duration_minutes))
      : 0;
  // Peak simultaneous guests across the group span (client-side sweep).
  const boundaries: { at: number; d: number }[] = [];
  for (const b of sorted) {
    if (b.status !== "confirmed") continue;
    const s = instantToBangkok(b.starts_at);
    boundaries.push({ at: s.minutes, d: b.party_size }, { at: s.minutes + b.duration_minutes, d: -b.party_size });
  }
  boundaries.sort((a, b) => a.at - b.at || a.d - b.d);
  let peak = 0;
  let cur = 0;
  for (const b of boundaries) {
    cur += b.d;
    if (cur > peak) peak = cur;
  }
  const confirmed = sorted.filter((b) => b.status === "confirmed").length;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Overlapping reservations"
      width={480}
      footer={
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 7, width: "100%" }}>
          <button className="bk-btn" onClick={() => date && onOpenDay(date)}>
            Open day
          </button>
          <button
            className="bk-btn primary"
            onClick={() => {
              onClose();
              onNewBooking(startMinutes);
            }}
          >
            New booking
          </button>
        </div>
      }
    >
      <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12.5, color: "var(--fg-3)", marginTop: -6, marginBottom: 12 }}>
        <span className="bk-dot" style={shopColorStyle(shopColor) ?? undefined} aria-hidden="true" />
        {shopName} ·{" "}
        {date ? new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }) : ""} ·{" "}
        {minutesToTime(startMinutes)}–{minutesToTime(endMinutes)}
      </div>

      <div className="bk-context">
        <div style={{ fontSize: 12.5, color: "var(--fg-2)" }}>Peak simultaneous booked guests</div>
        <div className="numbers">
          <strong data-warning={capacityLimit !== null && peak > capacityLimit} style={capacityLimit !== null && peak > capacityLimit ? { color: "var(--warn)" } : undefined}>
            {peak}
          </strong>
          {capacityLimit !== null && <span className="subtext">/ {capacityLimit} indicative</span>}
        </div>
        <div className="subtext">
          {confirmed} reservations in this overlapping group · walk-ins excluded
        </div>
      </div>

      <div>
        {sorted.map((b) => {
          const s = instantToBangkok(b.starts_at);
          const cancelled = b.status === "cancelled";
          return (
            <div key={b.id} className="bk-statusline">
              <span style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                <span style={{ fontWeight: 600, fontSize: 13, color: cancelled ? "var(--fg-4)" : "var(--fg)", textDecoration: cancelled ? "line-through" : "none" }}>
                  {b.guest_name}
                </span>
                <span style={{ fontSize: 11.5, color: "var(--fg-3)", fontVariantNumeric: "tabular-nums", fontFamily: '"JetBrains Mono", ui-monospace, monospace' }}>
                  {minutesToTime(s.minutes)}–{minutesToTime(s.minutes + b.duration_minutes)} · {b.party_size} guests
                  {cancelled ? " · cancelled" : ""}
                </span>
              </span>
              <button className="bk-btn" onClick={() => onOpenBooking(b)} disabled={cancelled}>
                Open ›
              </button>
            </div>
          );
        })}
      </div>
    </Modal>
  );
}

/** B08 — schedule-change confirmation: explicit old → new delta. */
export function RescheduleDialog({
  open,
  booking,
  from,
  to,
  shopName,
  onClose,
  onConfirm,
}: {
  open: boolean;
  booking: Booking | null;
  from: { date: string; minutes: number } | null;
  to: { date: string; minutes: number } | null;
  shopName: string;
  onClose: () => void;
  onConfirm: () => void;
}) {
  if (!booking || !from || !to) return null;
  const same = from.date === to.date && from.minutes === to.minutes;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Confirm schedule change"
      width={400}
      footer={
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 7 }}>
          <button className="bk-btn" onClick={onClose}>
            Cancel
          </button>
          <button className="bk-btn primary" onClick={onConfirm} disabled={same}>
            Confirm move
          </button>
        </div>
      }
    >
      <div className="bk-context" style={{ marginBottom: 10 }}>
        <div style={{ fontSize: 12.5, color: "var(--fg-2)" }}>
          <strong style={{ color: "var(--fg)" }}>{booking.guest_name}</strong> · {booking.party_size} guests · {shopName}
        </div>
        <div className="numbers">
          <strong>{fmtDT(from.date, from.minutes)}</strong>
          <span className="arrow" aria-hidden="true">→</span>
          <strong style={same ? undefined : { color: "var(--accent)" }}>{fmtDT(to.date, to.minutes)}</strong>
        </div>
        <div className="subtext">Visit stays 30 minutes · ends by 21:00 Bangkok</div>
      </div>
      {same && <p style={{ fontSize: 12, color: "var(--warn)", margin: 0 }}>Nothing changed — drop on a different slot.</p>}
    </Modal>
  );
}

function fmtDT(date: string, minutes: number): string {
  const d = new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  return `${d} ${minutesToTime(minutes)}`;
}
