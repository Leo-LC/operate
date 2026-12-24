"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Drawer } from "@/components/ui/drawer";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { minutesToTime } from "@/modules/bookings/lib/time";
import { CHANNEL_LABELS_V4 } from "@/modules/bookings/lib/validation";
import type { Booking, BookingShop } from "@/modules/bookings/types";
import { shopColorStyle } from "@/lib/shop-colors";

const ORIGIN_LABELS: Record<string, string> = {
  operate: "Formulaire",
  calendar_import: "Import Calendar",
  calendar_edit: "Édition Calendar",
};

interface Props {
  open: boolean;
  booking: Booking | null;
  shop: BookingShop | undefined;
  onClose: () => void;
  onEdit: (booking: Booking) => void;
  onSaved: () => void;
}

/**
 * Booking detail drawer (V4 B06): guest + status + reference, one visit card,
 * channel/origin secondary line, customer, notes, delivery states, collapsed
 * history. Vertical whitespace instead of row dividers; one subtle divider
 * above the footer.
 */
export function BookingDetailDrawer({ open, booking, shop, onClose, onEdit, onSaved }: Props) {
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [notifyEmail, setNotifyEmail] = useState(false);
  const [working, setWorking] = useState(false);

  useEffect(() => {
    if (open) {
      setConfirmCancel(false);
      setNotifyEmail(false);
    }
  }, [open, booking?.id]);

  if (!booking) return null;
  const cancelled = booking.status === "cancelled";
  const start = new Date(new Date(booking.starts_at).getTime() + 7 * 3600_000);
  const dateStr = start.toISOString().slice(0, 10);
  const startMinutes = start.getUTCHours() * 60 + start.getUTCMinutes();

  async function cancel() {
    if (!booking || working) return;
    setWorking(true);
    try {
      const res = await fetch(`/api/bookings/${booking.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "cancelled", version: booking.version }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      toast.success("Réservation annulée");
      // Email cancellation is queued once the transactional phase lands; the
      // checkbox here is display-only until then.
      void notifyEmail;
      onSaved();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Échec de l'annulation");
    } finally {
      setWorking(false);
    }
  }

  return (
    <>
      <Drawer
        open={open}
        onClose={onClose}
        width={420}
        title={
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            {booking.guest_name}
            <span
              style={{
                fontSize: 10.5,
                padding: "1px 8px",
                borderRadius: "var(--r-pill)",
                border: `1px solid ${cancelled ? "var(--bad)" : "color-mix(in srgb, var(--good) 50%, var(--line))"}`,
                color: cancelled ? "var(--bad)" : "var(--good)",
              }}
            >
              {cancelled ? "annulée" : "confirmée"}
            </span>
          </span>
        }
        description={booking.reference ?? undefined}
        footer={
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            {!cancelled && (
              <Button variant="ghost" size="sm" style={{ color: "var(--bad)" }} onClick={() => setConfirmCancel(true)}>
                Cancel booking
              </Button>
            )}
            {!cancelled && (
              <div style={{ marginLeft: "auto" }}>
                <Button size="sm" onClick={() => onEdit(booking)}>
                  Edit booking
                </Button>
              </div>
            )}
          </div>
        }
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {/* Visit card */}
          <div
            style={{
              borderRadius: "var(--r-md)",
              border: "1px solid var(--line)",
              background: "var(--bg-2)",
              padding: "10px 12px",
              ...shopColorStyle(shop?.color ?? null),
            }}
          >
            <div style={{ fontSize: 11.5, color: "var(--fg-3)" }}>
              {new Date(`${dateStr}T12:00:00Z`).toLocaleDateString("fr-FR", {
                weekday: "long",
                day: "numeric",
                month: "long",
              })}
            </div>
            <div style={{ display: "flex", alignItems: "baseline", gap: 10, marginTop: 2 }}>
              <span style={{ fontSize: 26, fontWeight: 600, color: "var(--fg)", fontVariantNumeric: "tabular-nums" }}>
                {minutesToTime(startMinutes)}
              </span>
              <span style={{ fontSize: 12, color: "var(--fg-3)", display: "inline-flex", alignItems: "center", gap: 6 }}>
                <span className="shop-dot" style={shopColorStyle(shop?.color ?? null) ?? undefined} aria-hidden="true" />
                {shop?.name ?? booking.location_id}
              </span>
              <span style={{ marginLeft: "auto", fontSize: 15, fontWeight: 600, color: "var(--fg)" }}>
                {booking.party_size} p.
              </span>
            </div>
          </div>

          <div style={{ fontSize: 11.5, color: "var(--fg-4)" }}>
            {CHANNEL_LABELS_V4[booking.channel]} · {ORIGIN_LABELS[booking.origin] ?? booking.origin}
          </div>

          {/* Customer */}
          <div>
            <div style={{ fontSize: 11.5, fontWeight: 500, color: "var(--fg-3)", marginBottom: 3 }}>Client</div>
            {booking.guest_email ? (
              <div style={{ fontSize: 13, color: "var(--fg)", wordBreak: "break-word" }}>{booking.guest_email}</div>
            ) : (
              <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12.5, color: "var(--warn)" }}>
                <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: 99, background: "var(--warn)" }} />
                Pas d’email — pas de confirmation possible
              </div>
            )}
          </div>

          {booking.notes && (
            <div>
              <div style={{ fontSize: 11.5, fontWeight: 500, color: "var(--fg-3)", marginBottom: 3 }}>Notes</div>
              <div style={{ fontSize: 13, color: "var(--fg-2)", whiteSpace: "pre-wrap" }}>{booking.notes}</div>
            </div>
          )}

          {/* Delivery (integrations land in the Calendar/email phase) */}
          <div>
            <div style={{ fontSize: 11.5, fontWeight: 500, color: "var(--fg-3)", marginBottom: 3 }}>Envois</div>
            <div style={{ fontSize: 12, color: "var(--fg-4)", display: "flex", flexDirection: "column", gap: 2 }}>
              <span>Google Calendar — connexion à venir</span>
              <span>Confirmation email — à venir</span>
            </div>
          </div>
        </div>
      </Drawer>

      {/* Cancel dialog (B09): summarizes who/where/when; email choice explicit. */}
      <Modal
        open={confirmCancel}
        onClose={() => setConfirmCancel(false)}
        title="Annuler la réservation ?"
        width={380}
        footer={
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <Button variant="outline" size="sm" onClick={() => setConfirmCancel(false)} disabled={working}>
              Garder
            </Button>
            <Button variant="destructive" size="sm" onClick={cancel} disabled={working}>
              {working ? "…" : "Confirmer l'annulation"}
            </Button>
          </div>
        }
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 10, fontSize: 13, color: "var(--fg-2)" }}>
          <div>
            <strong style={{ color: "var(--fg)" }}>{booking.guest_name}</strong> · {shop?.name} ·{" "}
            {new Date(`${dateStr}T12:00:00Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })} à{" "}
            {minutesToTime(startMinutes)} ({booking.party_size} p.)
          </div>
          {booking.guest_email && (
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5 }}>
              <input
                type="checkbox"
                checked={notifyEmail}
                onChange={(e) => setNotifyEmail(e.target.checked)}
                disabled
                style={{ width: 14, height: 14, accentColor: "var(--accent)" }}
              />
              <span style={{ color: "var(--fg-4)" }}>Prévenir le client par email (envoi d’emails à venir)</span>
            </label>
          )}
          <div style={{ fontSize: 11.5, color: "var(--fg-4)" }}>
            L’annulation est conservée dans l’audit ; la projection Calendar sera retirée quand la sync sera active.
          </div>
        </div>
      </Modal>
    </>
  );
}
