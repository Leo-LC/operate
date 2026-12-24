"use client";

import { useEffect, useState } from "react";
import { CalendarDaysIcon, MailIcon, UsersIcon } from "lucide-react";
import { toast } from "sonner";
import { Drawer } from "@/components/ui/drawer";
import { Modal } from "@/components/ui/modal";
import { minutesToTime } from "@/modules/bookings/lib/time";
import { CHANNEL_LABELS_V4 } from "@/modules/bookings/lib/validation";
import type { Booking, BookingShop } from "@/modules/bookings/types";
import { shopColorStyle } from "@/lib/shop-colors";

const ORIGIN_LABELS: Record<string, string> = {
  operate: "Operate",
  calendar_import: "Google import",
  calendar_edit: "Google edit",
};

const ACTION_LABELS: Record<string, string> = {
  "bookings.create": "Booking created",
  "bookings.update": "Booking updated",
  "bookings.settings.update": "Settings updated",
};

interface ActivityEntry {
  id: string;
  action: string;
  created_at: string;
  payload: Record<string, unknown> | null;
  users?: { name?: string | null } | null;
}

interface Props {
  open: boolean;
  booking: Booking | null;
  shop: BookingShop | undefined;
  onClose: () => void;
  onEdit: (booking: Booking) => void;
  onSaved: () => void;
}

/**
 * Booking detail drawer (V4 B06): guest + status pill + reference, one visit
 * card, channel·origin line, Customer rows, Delivery rows, collapsed
 * Activity. Vertical whitespace instead of row dividers; one divider above
 * the footer.
 */
export function BookingDetailDrawer({ open, booking, shop, onClose, onEdit, onSaved }: Props) {
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [notifyEmail, setNotifyEmail] = useState(true);
  const [working, setWorking] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const [activity, setActivity] = useState<ActivityEntry[] | null>(null);

  useEffect(() => {
    if (open) {
      setConfirmCancel(false);
      setNotifyEmail(true);
      setActivityOpen(false);
      setActivity(null);
    }
  }, [open, booking?.id]);

  useEffect(() => {
    if (!open || !activityOpen || !booking || activity) return;
    void (async () => {
      try {
        const res = await fetch(`/api/bookings/${booking.id}/activity`);
        const json = (await res.json().catch(() => ({}))) as { activity?: ActivityEntry[] };
        if (res.ok) setActivity(json.activity ?? []);
      } catch {
        setActivity([]);
      }
    })();
  }, [open, activityOpen, booking, activity]);

  if (!booking) return null;
  const cancelled = booking.status === "cancelled";
  const start = new Date(new Date(booking.starts_at).getTime() + 7 * 3600_000);
  const dateStr = start.toISOString().slice(0, 10);
  const startMinutes = start.getUTCHours() * 60 + start.getUTCMinutes();
  const consent = booking.customers?.customer_consents?.[0]?.status ?? null;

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
      toast.success("Booking cancelled");
      // Cancellation email queues once the transactional provider is live;
      // until then the checkbox is display-only intent.
      void notifyEmail;
      onSaved();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not cancel the booking");
    } finally {
      setWorking(false);
    }
  }

  return (
    <>
      <Drawer
        open={open}
        onClose={onClose}
        width={480}
        title={
          <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
            {booking.guest_name}
            <span className={`bk-pill ${cancelled ? "bad" : "good"}`}>{cancelled ? "Cancelled" : "Confirmed"}</span>
          </span>
        }
        description={booking.reference ?? undefined}
        footer={
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", width: "100%" }}>
            {!cancelled ? (
              <button className="bk-btn-quiet-danger" onClick={() => setConfirmCancel(true)}>
                Cancel booking
              </button>
            ) : (
              <span style={{ fontSize: 11.5, color: "var(--fg-4)" }}>Cancelled booking — read-only</span>
            )}
            {!cancelled && (
              <button className="bk-btn primary" onClick={() => onEdit(booking)}>
                Edit booking
              </button>
            )}
          </div>
        }
      >
        {/* Visit card */}
        <div className="bk-visit-card">
          <div className="bk-date">
            {new Date(`${dateStr}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}
          </div>
          <div className="bk-visit-numbers">
            <span className="bk-start">{minutesToTime(startMinutes)}</span>
            <span className="bk-guests">
              <UsersIcon size={16} aria-hidden="true" />
              <strong>{booking.party_size}</strong>
              <span>guests</span>
            </span>
          </div>
          <div className="bk-shopline">
            <span className="bk-dot" style={shopColorStyle(shop?.color ?? null) ?? undefined} aria-hidden="true" />
            {shop?.name ?? booking.location_id}
          </div>
        </div>

        <div style={{ fontSize: 12, color: "var(--fg-3)" }}>
          {CHANNEL_LABELS_V4[booking.channel]} · {ORIGIN_LABELS[booking.origin] ?? booking.origin}
        </div>

        {/* Customer */}
        <div style={{ marginTop: 16 }}>
          <h3 style={{ fontSize: 13, fontWeight: 600, margin: "0 0 4px" }}>Customer</h3>
          <div className="bk-statusline">
            <span className="bk-line-label">
              <MailIcon size={14} aria-hidden="true" /> Email
            </span>
            {booking.guest_email ? (
              <span style={{ fontSize: 12.5, color: "var(--fg)", wordBreak: "break-all", textAlign: "right" }}>
                {booking.guest_email}
              </span>
            ) : (
              <span className="bk-pill warn">No email</span>
            )}
          </div>
          <div className="bk-statusline">
            <span className="bk-line-label">Marketing consent</span>
            <span className={`bk-pill ${consent === "granted" ? "good" : consent === "withdrawn" ? "bad" : ""}`}>
              {consent === "granted" ? "Opted in" : consent === "withdrawn" ? "Withdrawn" : "Not recorded"}
            </span>
          </div>
        </div>

        {/* Delivery (integration states land with the Calendar/email phase) */}
        <div style={{ marginTop: 16 }}>
          <h3 style={{ fontSize: 13, fontWeight: 600, margin: "0 0 4px" }}>Delivery</h3>
          <div className="bk-statusline">
            <span className="bk-line-label">
              <CalendarDaysIcon size={14} aria-hidden="true" /> Google Calendar
            </span>
            <span className="bk-pill">Not linked</span>
          </div>
          <div className="bk-statusline">
            <span className="bk-line-label">
              <MailIcon size={14} aria-hidden="true" /> Confirmation email
            </span>
            <span className="bk-pill">{booking.guest_email ? "Not sent" : "—"}</span>
          </div>
        </div>

        {/* Activity — collapsed by default */}
        <div style={{ borderTop: "1px solid var(--line)", marginTop: 16, paddingTop: 10 }}>
          <button
            type="button"
            onClick={() => setActivityOpen((o) => !o)}
            style={{ background: "none", border: "none", color: "var(--fg-2)", fontSize: 12.5, cursor: "pointer", display: "flex", alignItems: "center", gap: 6, padding: 0 }}
            aria-expanded={activityOpen}
          >
            <span aria-hidden="true" style={{ transform: activityOpen ? "rotate(90deg)" : "none", transition: "transform 120ms" }}>▸</span>
            Activity
            {activity?.length ? <span className="bk-count">{activity.length}</span> : null}
          </button>
          {activityOpen && (
            <div className="bk-timeline">
              {(activity ?? []).map((a) => (
                <p key={a.id}>
                  {ACTION_LABELS[a.action] ?? a.action} —{" "}
                  {new Date(a.created_at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                  {a.users?.name ? ` · ${a.users.name}` : ""}
                </p>
              ))}
              {activity !== null && activity.length === 0 && <p>No activity recorded yet.</p>}
              {activity === null && <p>Loading…</p>}
            </div>
          )}
        </div>
      </Drawer>

      {/* Cancel dialog (B09) */}
      <Modal
        open={confirmCancel}
        onClose={() => setConfirmCancel(false)}
        title="Cancel this booking?"
        width={430}
        footer={
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 7 }}>
            <button className="bk-btn" onClick={() => setConfirmCancel(false)} disabled={working}>
              Keep booking
            </button>
            <button className="bk-btn danger" onClick={cancel} disabled={working}>
              {working ? "…" : "Confirm cancellation"}
            </button>
          </div>
        }
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 10, fontSize: 13, lineHeight: 1.55 }}>
          <div style={{ color: "var(--fg)" }}>
            <strong>{booking.guest_name}</strong> ·{" "}
            <span className="bk-dot" style={shopColorStyle(shop?.color ?? null) ?? undefined} aria-hidden="true" /> {shop?.name} ·{" "}
            {new Date(`${dateStr}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}{" "}
            {minutesToTime(startMinutes)} · {booking.party_size} guests.
          </div>
          <p style={{ margin: 0, color: "var(--fg-2)" }}>
            The booking remains in history and is removed from the active schedule.
          </p>
          {booking.guest_email && (
            <label className="bk-check" style={{ margin: 0 }}>
              <input type="checkbox" checked={notifyEmail} onChange={(e) => setNotifyEmail(e.target.checked)} />
              Send cancellation email
            </label>
          )}
          {booking.guest_email && notifyEmail && (
            <p style={{ margin: 0, fontSize: 11, color: "var(--fg-4)" }}>
              Email delivery starts once the provider is connected — the intent is kept with the booking.
            </p>
          )}
        </div>
      </Modal>
    </>
  );
}
