"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { toast } from "sonner";
import { Drawer } from "@/components/ui/drawer";
import { DateInput } from "@/components/ui/date-input";
import { ShopSingleSelect } from "@/components/ui/filters/ShopSingleSelect";
import { PillButton } from "@/components/ui/pill-button";
import { Button } from "@/components/ui/button";
import type { ShopOption } from "@/components/ui/filters/types";
import {
  formatDuration,
  instantToBangkok,
  isPlausibleEmail,
  minutesToTime,
  timeToMinutes,
} from "@/modules/bookings/lib/time";
import { overlapSummary, type OverlapSource } from "@/modules/bookings/lib/overlap";
import { BOOKING_CHANNELS, CHANNEL_LABELS, type Booking, type BookingChannel } from "@/modules/bookings/types";

const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240];

export interface DrawerPrefill {
  locationId: string;
  date: string;
  minutes: number;
}

interface Props {
  open: boolean;
  mode: "create" | "edit";
  shops: ShopOption[];
  booking: Booking | null;
  prefill: DrawerPrefill | null;
  /** Same-shop bookings used for the overlap projection (already date-filtered). */
  overlapSources: OverlapSource[];
  onClose: () => void;
  onSaved: () => void;
}

const labelStyle: CSSProperties = {
  display: "block",
  fontSize: 11.5,
  fontWeight: 500,
  color: "var(--fg-3)",
  marginBottom: 4,
};
const inputStyle: CSSProperties = {
  width: "100%",
  height: 34,
  padding: "0 10px",
  borderRadius: "var(--r-sm)",
  border: "1px solid var(--line)",
  background: "var(--bg-2)",
  color: "var(--fg)",
  fontSize: 13,
  outline: "none",
};

/** Create/edit booking drawer. Failures never clear the form (draft preserved). */
export function BookingDrawer({
  open,
  mode,
  shops,
  booking,
  prefill,
  overlapSources,
  onClose,
  onSaved,
}: Props) {
  const [shopId, setShopId] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("12:00");
  const [duration, setDuration] = useState(30);
  const [partySize, setPartySize] = useState(2);
  const [guestName, setGuestName] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [channel, setChannel] = useState<BookingChannel>("messenger");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);

  // Re-seed the form each time the drawer opens for a target booking/prefill.
  useEffect(() => {
    if (!open) return;
    setConfirmCancel(false);
    if (mode === "edit" && booking) {
      const start = instantToBangkok(booking.starts_at);
      setShopId(booking.location_id);
      setDate(start.date);
      setTime(minutesToTime(start.minutes));
      setDuration(booking.duration_minutes);
      setPartySize(booking.party_size);
      setGuestName(booking.guest_name);
      setGuestEmail(booking.guest_email ?? "");
      setChannel(booking.channel);
      setNotes(booking.notes ?? "");
    } else if (prefill) {
      setShopId(prefill.locationId);
      setDate(prefill.date);
      setTime(minutesToTime(prefill.minutes));
      setDuration(30);
      setPartySize(2);
      setGuestName("");
      setGuestEmail("");
      setChannel("messenger");
      setNotes("");
    }
  }, [open, mode, booking, prefill]);

  const overlaps = useMemo(
    () => overlapSummary(overlapSources, timeToMinutes(time) ?? 0, (timeToMinutes(time) ?? 0) + duration),
    [overlapSources, time, duration],
  );

  async function save() {
    if (submitting) return;
    const startMin = timeToMinutes(time);
    if (!shopId) return toast.error("Choisis un shop");
    if (!date) return toast.error("Choisis une date");
    if (startMin === null) return toast.error("Heure invalide (HH:MM)");
    if (!guestName.trim()) return toast.error("Nom de l'invité requis");
    if (guestEmail.trim() && !isPlausibleEmail(guestEmail)) return toast.error("Email invalide");
    setSubmitting(true);
    try {
      const payload = {
        location_id: shopId,
        date,
        start_time: minutesToTime(startMin),
        duration_minutes: duration,
        party_size: partySize,
        guest_name: guestName.trim(),
        guest_email: guestEmail.trim() || null,
        channel,
        notes: notes.trim() || null,
        capture_source: "form" as const,
      };
      if (mode === "create") {
        await api("/api/bookings", { method: "POST", body: JSON.stringify(payload) });
        toast.success("Réservation créée");
      } else if (booking) {
        await api(`/api/bookings/${booking.id}`, {
          method: "PATCH",
          body: JSON.stringify({ ...payload, version: booking.version }),
        });
        toast.success("Réservation mise à jour");
      }
      onSaved();
      onClose();
    } catch (err) {
      // Draft intentionally preserved so nothing is retyped.
      toast.error(err instanceof Error ? err.message : "Échec de l'enregistrement");
    } finally {
      setSubmitting(false);
    }
  }

  async function setStatus(status: "cancelled" | "confirmed") {
    if (!booking || submitting) return;
    setSubmitting(true);
    try {
      await api(`/api/bookings/${booking.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status, version: booking.version }),
      });
      toast.success(status === "cancelled" ? "Réservation annulée" : "Réservation rétablie");
      onSaved();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Échec");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={mode === "create" ? "New booking" : "Modifier la réservation"}
      description={mode === "create" ? "Times are Bangkok (GMT+7)" : undefined}
      width={420}
      footer={
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          {mode === "edit" && booking && !confirmCancel && (
            <Button
              variant={booking.status === "cancelled" ? "outline" : "destructive"}
              size="sm"
              onClick={() => (booking.status === "cancelled" ? setStatus("confirmed") : setConfirmCancel(true))}
              disabled={submitting}
            >
              {booking.status === "cancelled" ? "Rétablir" : "Annuler la résa"}
            </Button>
          )}
          {confirmCancel && (
            <Button variant="destructive" size="sm" onClick={() => setStatus("cancelled")} disabled={submitting}>
              Confirmer l’annulation ?
            </Button>
          )}
          <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
            <Button variant="outline" size="sm" onClick={onClose} disabled={submitting}>
              Fermer
            </Button>
            <Button size="sm" onClick={save} disabled={submitting}>
              {submitting ? "…" : mode === "create" ? "Créer" : "Enregistrer"}
            </Button>
          </div>
        </div>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div>
          <span style={labelStyle}>Shop</span>
          <ShopSingleSelect options={shops} value={shopId} onChange={setShopId} />
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <div>
            <span style={labelStyle}>Date</span>
            <DateInput value={date} onChange={(e: { target: { value: string } }) => setDate(e.target.value)} />
          </div>
          <div>
            <span style={labelStyle}>Heure (Bangkok)</span>
            <input
              style={inputStyle}
              value={time}
              onChange={(e) => setTime(autoColon(e.target.value))}
              placeholder="18:30"
              inputMode="numeric"
            />
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <div>
            <span style={labelStyle}>Durée</span>
            <select style={inputStyle} value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
              {DURATIONS.map((d) => (
                <option key={d} value={d}>
                  {formatDuration(d)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <span style={labelStyle}>Personnes</span>
            <input
              style={inputStyle}
              type="number"
              min={1}
              max={100}
              value={partySize}
              onChange={(e) => setPartySize(Math.max(1, Number(e.target.value) || 1))}
            />
          </div>
        </div>

        <div>
          <span style={labelStyle}>Nom de l’invité</span>
          <input style={inputStyle} value={guestName} onChange={(e) => setGuestName(e.target.value)} placeholder="Nom" />
        </div>

        <div>
          <span style={labelStyle}>Email</span>
          <input
            style={inputStyle}
            value={guestEmail}
            onChange={(e) => setGuestEmail(e.target.value)}
            placeholder="email@exemple.com"
            type="email"
          />
          {!guestEmail.trim() && (
            <span style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 5, fontSize: 11.5, color: "var(--warn)" }}>
              <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: 99, background: "var(--warn)", flexShrink: 0 }} />
              Pas d’email — la résa restera sans confirmation (ajout possible plus tard)
            </span>
          )}
        </div>

        <div>
          <span style={labelStyle}>Canal</span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {BOOKING_CHANNELS.map((c) => (
              <PillButton key={c} active={channel === c} onClick={() => setChannel(c)}>
                {CHANNEL_LABELS[c]}
              </PillButton>
            ))}
          </div>
        </div>

        <div>
          <span style={labelStyle}>Notes</span>
          <textarea
            style={{ ...inputStyle, height: 64, padding: "8px 10px", resize: "vertical" }}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Allergies, occasion, …"
          />
        </div>

        {/* Projected totals for the overlapping interval — walk-ins excluded */}
        <div
          style={{
            borderRadius: "var(--r-sm)",
            border: "1px solid var(--line)",
            background: "var(--bg-2)",
            padding: "8px 10px",
            fontSize: 12,
            color: "var(--fg-2)",
          }}
        >
          <span style={{ fontWeight: 500, color: "var(--fg)" }}>
            Chevauchement : {overlaps.count} résa · {overlaps.guests} invités
          </span>
          <span style={{ color: "var(--fg-4)" }}> sur {formatDuration(duration)} — walk-ins exclus</span>
        </div>
      </div>
    </Drawer>
  );
}

/** Insert the colon as the user types: "1830" → "18:30". */
function autoColon(raw: string): string {
  const digits = raw.replace(/[^0-9]/g, "").slice(0, 4);
  if (raw.includes(":")) return raw;
  if (digits.length === 4) return `${digits.slice(0, 2)}:${digits.slice(2)}`;
  if (digits.length === 3) return `${digits.slice(0, 2)}:${digits.slice(2)}`;
  return digits;
}

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json;
}
