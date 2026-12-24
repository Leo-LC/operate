"use client";

import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { minutesToTime, instantToBangkok } from "@/modules/bookings/lib/time";
import { CHANNEL_LABELS_V4 } from "@/modules/bookings/lib/validation";
import type { Booking } from "@/modules/bookings/types";
import { shopColorStyle } from "@/lib/shop-colors";

/** B20 — compact overlapping group: inspect each booking independently. */
export function GroupDrawer({
  open,
  date,
  bookings,
  shopName,
  shopColor,
  onClose,
  onOpenBooking,
  onNewBooking,
}: {
  open: boolean;
  date: string | null;
  bookings: Booking[];
  shopName: string;
  shopColor: Parameters<typeof shopColorStyle>[0];
  onClose: () => void;
  onOpenBooking: (b: Booking) => void;
  onNewBooking: (minutes: number) => void;
}) {
  const sorted = [...bookings].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const startMinutes = sorted.length > 0 ? instantToBangkok(sorted[0].starts_at).minutes : 0;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`${sorted.length} réservations groupées`}
      description={
        date
          ? `${new Date(`${date}T12:00:00Z`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })} · ${shopName}`
          : undefined
      }
      width={420}
      footer={
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <Button variant="outline" size="sm" onClick={onClose}>
            Fermer
          </Button>
          <Button
            size="sm"
            onClick={() => {
              onClose();
              onNewBooking(startMinutes);
            }}
          >
            New booking
          </Button>
        </div>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {sorted.map((b) => {
          const s = instantToBangkok(b.starts_at);
          const cancelled = b.status === "cancelled";
          return (
            <button
              key={b.id}
              type="button"
              onClick={() => {
                onClose();
                onOpenBooking(b);
              }}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                width: "100%",
                textAlign: "left",
                padding: "8px 10px",
                borderRadius: "var(--r-sm)",
                border: "1px solid var(--line)",
                background: "var(--bg-2)",
                color: "var(--fg)",
                cursor: "pointer",
                opacity: cancelled ? 0.5 : 1,
              }}
            >
              <span style={{ fontSize: 12, fontVariantNumeric: "tabular-nums", color: "var(--fg-2)", width: 100, flexShrink: 0 }}>
                {minutesToTime(s.minutes)}–{minutesToTime(s.minutes + b.duration_minutes)}
              </span>
              <span
                style={{
                  fontSize: 12.5,
                  fontWeight: 500,
                  flex: 1,
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  textDecoration: cancelled ? "line-through" : "none",
                }}
              >
                {b.guest_name}
              </span>
              <span style={{ fontSize: 12, color: "var(--fg-3)", flexShrink: 0 }}>{b.party_size} p.</span>
              <span style={{ fontSize: 10.5, color: "var(--fg-4)", flexShrink: 0 }}>
                {CHANNEL_LABELS_V4[b.channel]}
              </span>
            </button>
          );
        })}
        <div style={{ fontSize: 11, color: "var(--fg-4)", marginTop: 4 }}>
          {shopColor ? "" : ""}Peak = invités simultanés max (walk-ins exclus) — chaque résa reste indépendante.
        </div>
      </div>
    </Modal>
  );
}

/** B08 — schedule-change confirmation: explicit delta + optional notification. */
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
  const sameDay = from.date === to.date;
  const sameTime = from.minutes === to.minutes;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Confirmer le déplacement"
      width={380}
      footer={
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <Button variant="outline" size="sm" onClick={onClose}>
            Annuler le déplacement
          </Button>
          <Button size="sm" onClick={onConfirm}>
            Confirmer
          </Button>
        </div>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 10, fontSize: 13, color: "var(--fg-2)" }}>
        <div>
          <strong style={{ color: "var(--fg)" }}>{booking.guest_name}</strong> · {booking.party_size} p. · {shopName}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontVariantNumeric: "tabular-nums" }}>
          <span style={{ color: "var(--fg-4)" }}>
            {formatDateTime(from.date, from.minutes)}
          </span>
          <span aria-hidden="true">→</span>
          <span style={{ color: "var(--fg)", fontWeight: 500 }}>
            {formatDateTime(to.date, to.minutes)}
          </span>
        </div>
        {sameDay && sameTime && <div style={{ fontSize: 12, color: "var(--warn)" }}>Aucun changement.</div>}
        <div style={{ fontSize: 11.5, color: "var(--fg-4)" }}>
          Visite de 30 min (fixe). L’envoi d’une mise à jour client arrivera avec la phase email.
        </div>
      </div>
    </Modal>
  );
}

function formatDateTime(date: string, minutes: number): string {
  const d = new Date(`${date}T12:00:00Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
  return `${d} ${minutesToTime(minutes)}`;
}
