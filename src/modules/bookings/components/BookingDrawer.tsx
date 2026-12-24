"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Drawer } from "@/components/ui/drawer";
import type { ShopOption } from "@/components/ui/filters/types";
import { minutesToTime, timeToMinutes } from "@/modules/bookings/lib/time";
import { capacityAdvisory, type CapacitySource } from "@/modules/bookings/lib/capacity";
import { BOOKING_CHANNELS, type Booking, type BookingChannel } from "@/modules/bookings/types";
import { CHANNEL_LABELS_V4 } from "@/modules/bookings/lib/validation";

interface Props {
  open: boolean;
  mode: "create" | "edit";
  shops: ShopOption[];
  booking: Booking | null;
  prefill: { locationId: string; date: string; minutes: number } | null;
  /** Same-shop, same-day confirmed bookings for the advisory (already reduced). */
  overlapSources: CapacitySource[];
  /** Configured indicative peak limit (null = unknown). */
  capacityLimit: number | null;
  onClose: () => void;
  onSaved: () => void;
}

/** One creation/edit form (V4 B05/B07): fixed 30-minute visits, native controls. */
export function BookingDrawer({
  open,
  mode,
  shops,
  booking,
  prefill,
  overlapSources,
  capacityLimit,
  onClose,
  onSaved,
}: Props) {
  const [shopId, setShopId] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [partySize, setPartySize] = useState("");
  const [guestName, setGuestName] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [channel, setChannel] = useState<BookingChannel | "">("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState("");

  useEffect(() => {
    if (!open) return;
    setConfirmClose(false);
    setIdempotencyKey(crypto.randomUUID());
    if (mode === "edit" && booking) {
      const start = new Date(new Date(booking.starts_at).getTime() + 7 * 3600_000);
      setShopId(booking.location_id);
      setDate(start.toISOString().slice(0, 10));
      setTime(minutesToTime(start.getUTCHours() * 60 + start.getUTCMinutes()));
      setPartySize(String(booking.party_size));
      setGuestName(booking.guest_name);
      setGuestEmail(booking.guest_email ?? "");
      setMarketingOptIn(false);
      setChannel(booking.channel);
      setNotes(booking.notes ?? "");
    } else if (prefill) {
      setShopId(prefill.locationId);
      setDate(prefill.date);
      setTime(minutesToTime(prefill.minutes));
      setPartySize("");
      setGuestName("");
      setGuestEmail("");
      setMarketingOptIn(false);
      setChannel("");
      setNotes("");
    }
  }, [open, mode, booking, prefill]);

  const dirty = useMemo(() => {
    if (mode === "create") return !!(guestName.trim() || guestEmail.trim() || notes.trim() || channel);
    if (!booking) return false;
    const start = new Date(new Date(booking.starts_at).getTime() + 7 * 3600_000);
    return (
      shopId !== booking.location_id ||
      date !== start.toISOString().slice(0, 10) ||
      time !== minutesToTime(start.getUTCHours() * 60 + start.getUTCMinutes()) ||
      partySize !== String(booking.party_size) ||
      guestName !== booking.guest_name ||
      guestEmail !== (booking.guest_email ?? "") ||
      channel !== booking.channel ||
      notes !== (booking.notes ?? "")
    );
  }, [mode, booking, shopId, date, time, partySize, guestName, guestEmail, channel, notes]);

  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guestEmail.trim());

  // Advisory only when the projected peak exceeds the configured limit.
  const advisory = useMemo(() => {
    const startMin = timeToMinutes(time);
    if (startMin === null) return null;
    return capacityAdvisory(overlapSources, startMin, startMin + 30, Number(partySize) || 0, capacityLimit);
  }, [overlapSources, time, partySize, capacityLimit]);

  async function save() {
    if (submitting) return;
    const startMin = timeToMinutes(time);
    if (!shopId) return toast.error("Choose a shop");
    if (!date) return toast.error("Pick a date");
    if (startMin === null || time < "09:00" || time > "20:30") {
      return toast.error("Start must be between 09:00 and 20:30");
    }
    const party = Number(partySize);
    if (!Number.isInteger(party) || party < 1) return toast.error("Party size is required");
    if (!guestName.trim()) return toast.error("Guest name is required");
    if (guestEmail.trim() && !emailValid) return toast.error("Email is not valid");
    if (!channel) return toast.error("Select a channel");
    setSubmitting(true);
    try {
      const payload = {
        id: mode === "create" ? idempotencyKey : undefined,
        location_id: shopId,
        date,
        start_time: minutesToTime(startMin),
        party_size: party,
        guest_name: guestName.trim(),
        guest_email: guestEmail.trim() || null,
        channel,
        notes: notes.trim() || null,
        marketing_opt_in: marketingOptIn && emailValid,
      };
      const res = await fetch(mode === "create" ? "/api/bookings" : `/api/bookings/${booking!.id}`, {
        method: mode === "create" ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(mode === "create" ? payload : { ...payload, id: undefined, version: booking!.version }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string; details?: { message: string }[] };
      if (!res.ok) {
        const detail = json.details?.[0]?.message;
        throw new Error(detail ?? json.error ?? `HTTP ${res.status}`);
      }
      toast.success(mode === "create" ? "Booking created" : "Booking updated");
      onSaved();
      onClose();
    } catch (err) {
      // Draft intentionally preserved so nothing is retyped.
      toast.error(err instanceof Error ? err.message : "Could not save the booking");
    } finally {
      setSubmitting(false);
    }
  }

  function requestClose() {
    if (dirty && !confirmClose) {
      setConfirmClose(true);
      return;
    }
    onClose();
  }

  return (
    <Drawer
      open={open}
      onClose={requestClose}
      title={mode === "create" ? "New booking" : "Edit booking"}
      description={mode === "edit" ? booking?.reference ?? undefined : undefined}
      width={480}
      footer={
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 7, width: "100%" }}>
          {confirmClose ? (
            <button className="bk-btn" onClick={onClose}>
              Discard changes?
            </button>
          ) : (
            <button className="bk-btn ghost" onClick={requestClose} disabled={submitting}>
              Cancel
            </button>
          )}
          <button className="bk-btn primary" onClick={save} data-loading={submitting}>
            {submitting ? "Saving…" : mode === "create" ? "Save booking" : "Save changes"}
          </button>
        </div>
      }
    >
      <div className="bk-field">
        <label htmlFor="bk-shop">Shop *</label>
        <select id="bk-shop" className="bk-select" value={shopId} onChange={(e) => setShopId(e.target.value)}>
          <option value="" disabled>
            Select shop
          </option>
          {shops.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </div>

      <div className="bk-fields">
        <div className="bk-field">
          <label htmlFor="bk-date">Date *</label>
          <input
            id="bk-date"
            className="bk-input"
            type="date"
            value={date}
            min="2020-01-01"
            max="2099-12-31"
            onChange={(e) => setDate(e.target.value)}
          />
        </div>
        <div className="bk-field">
          <label htmlFor="bk-time">Time *</label>
          <input
            id="bk-time"
            className="bk-input"
            type="time"
            value={time}
            step={60}
            min="09:00"
            max="20:30"
            onChange={(e) => setTime(e.target.value)}
          />
        </div>
      </div>

      <div className="bk-field">
        <label htmlFor="bk-party">Guests *</label>
        <input
          id="bk-party"
          className="bk-input"
          type="number"
          min={1}
          max={100}
          placeholder="Party size"
          value={partySize}
          onChange={(e) => setPartySize(e.target.value)}
        />
      </div>

      {advisory?.aboveLimit && (
        <div className="bk-note warn" style={{ margin: "0 0 12px" }}>
          Projected peak {advisory.projectedPeak} simultaneous guests — above the indicative limit {advisory.limit}.
          You can still save this booking.
        </div>
      )}

      <div className="bk-field">
        <label htmlFor="bk-name">Guest name *</label>
        <input
          id="bk-name"
          className="bk-input"
          placeholder="Full name"
          value={guestName}
          onChange={(e) => setGuestName(e.target.value)}
        />
      </div>

      <div className="bk-field">
        <label htmlFor="bk-email">Email</label>
        <input
          id="bk-email"
          className="bk-input"
          type="email"
          placeholder="name@example.com"
          value={guestEmail}
          onChange={(e) => setGuestEmail(e.target.value)}
        />
      </div>

      <label className="bk-check">
        <input
          type="checkbox"
          checked={marketingOptIn}
          disabled={!guestEmail.trim() || !emailValid}
          onChange={(e) => setMarketingOptIn(e.target.checked)}
        />
        Agreed to receive news &amp; offers
      </label>

      <div className="bk-field">
        <label htmlFor="bk-channel">Channel *</label>
        <select id="bk-channel" className="bk-select" value={channel} onChange={(e) => setChannel(e.target.value as BookingChannel)}>
          <option value="" disabled>
            Select channel
          </option>
          {BOOKING_CHANNELS.map((c) => (
            <option key={c} value={c}>
              {CHANNEL_LABELS_V4[c]}
            </option>
          ))}
        </select>
      </div>

      <div className="bk-field">
        <label htmlFor="bk-notes">Notes (optional)</label>
        <textarea
          id="bk-notes"
          className="bk-textarea"
          placeholder="Add a note"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </div>
      {mode === "create" && (
        <p style={{ fontSize: 11, color: "var(--fg-4)", margin: 0 }}>Fixed 30-minute visit · ends by 21:00 Bangkok</p>
      )}
    </Drawer>
  );
}
