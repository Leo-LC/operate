"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { toast } from "sonner";
import { Drawer } from "@/components/ui/drawer";
import { DateInput } from "@/components/ui/date-input";
import { ShopSingleSelect } from "@/components/ui/filters/ShopSingleSelect";
import { PillButton } from "@/components/ui/pill-button";
import { Button } from "@/components/ui/button";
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

type ConfirmClose = null | "closing";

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

/** One creation/edit form (V4 B05/B07): fixed 30-minute visits. */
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
  const [time, setTime] = useState("12:00");
  const [partySize, setPartySize] = useState(2);
  const [guestName, setGuestName] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [channel, setChannel] = useState<BookingChannel>("messenger");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [confirmClose, setConfirmClose] = useState<ConfirmClose>(null);
  const [idempotencyKey, setIdempotencyKey] = useState<string>("");

  // Re-seed the form each time the drawer opens for a target booking/prefill.
  useEffect(() => {
    if (!open) return;
    setConfirmClose(null);
    setIdempotencyKey(crypto.randomUUID());
    if (mode === "edit" && booking) {
      const start = new Date(new Date(booking.starts_at).getTime() + 7 * 3600_000);
      setShopId(booking.location_id);
      setDate(start.toISOString().slice(0, 10));
      setTime(minutesToTime(start.getUTCHours() * 60 + start.getUTCMinutes()));
      setPartySize(booking.party_size);
      setGuestName(booking.guest_name);
      setGuestEmail(booking.guest_email ?? "");
      setMarketingOptIn(false);
      setChannel(booking.channel);
      setNotes(booking.notes ?? "");
    } else if (prefill) {
      setShopId(prefill.locationId);
      setDate(prefill.date);
      setTime(minutesToTime(prefill.minutes));
      setPartySize(2);
      setGuestName("");
      setGuestEmail("");
      setMarketingOptIn(false);
      setChannel("messenger");
      setNotes("");
    }
  }, [open, mode, booking, prefill]);

  const dirty = useMemo(() => {
    if (mode === "create") {
      return !!(guestName.trim() || guestEmail.trim() || notes.trim());
    }
    if (!booking) return false;
    const start = new Date(new Date(booking.starts_at).getTime() + 7 * 3600_000);
    return (
      shopId !== booking.location_id ||
      date !== start.toISOString().slice(0, 10) ||
      time !== minutesToTime(start.getUTCHours() * 60 + start.getUTCMinutes()) ||
      partySize !== booking.party_size ||
      guestName !== booking.guest_name ||
      guestEmail !== (booking.guest_email ?? "") ||
      channel !== booking.channel ||
      notes !== (booking.notes ?? "")
    );
  }, [mode, booking, shopId, date, time, partySize, guestName, guestEmail, channel, notes]);

  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guestEmail.trim());

  // Live advisory: only rendered when the projected peak exceeds the limit.
  const advisory = useMemo(() => {
    const startMin = timeToMinutes(time);
    if (startMin === null) return null;
    return capacityAdvisory(overlapSources, startMin, startMin + 30, partySize, capacityLimit);
  }, [overlapSources, time, partySize, capacityLimit]);

  async function save() {
    if (submitting) return;
    const startMin = timeToMinutes(time);
    if (!shopId) return toast.error("Choisis un shop");
    if (!date) return toast.error("Choisis une date");
    if (startMin === null || time < "09:00" || time > "20:30") {
      return toast.error("Heure entre 09:00 et 20:30 (fin 21:00)");
    }
    if (!guestName.trim()) return toast.error("Nom de l'invité requis");
    if (guestEmail.trim() && !emailValid) return toast.error("Email invalide");
    setSubmitting(true);
    try {
      const payload = {
        id: mode === "create" ? idempotencyKey : undefined,
        location_id: shopId,
        date,
        start_time: minutesToTime(startMin),
        party_size: partySize,
        guest_name: guestName.trim(),
        guest_email: guestEmail.trim() || null,
        channel,
        notes: notes.trim() || null,
        marketing_opt_in: mode === "create" ? marketingOptIn && emailValid : marketingOptIn && emailValid,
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
      toast.success(mode === "create" ? "Réservation créée" : "Réservation mise à jour");
      onSaved();
      onClose();
    } catch (err) {
      // Draft intentionally preserved so nothing is retyped.
      toast.error(err instanceof Error ? err.message : "Échec de l'enregistrement");
    } finally {
      setSubmitting(false);
    }
  }

  function requestClose() {
    if (dirty && confirmClose !== "closing") {
      setConfirmClose("closing");
      return;
    }
    onClose();
  }

  return (
    <Drawer
      open={open}
      onClose={requestClose}
      title={mode === "create" ? "New booking" : "Modifier la réservation"}
      width={440}
      footer={
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          {confirmClose === "closing" ? (
            <Button variant="outline" size="sm" onClick={onClose}>
              Fermer sans enregistrer ?
            </Button>
          ) : (
            <span style={{ fontSize: 11, color: "var(--fg-4)" }}>Visite de 30 min · fin ≤ 21:00</span>
          )}
          <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
            <Button variant="outline" size="sm" onClick={requestClose} disabled={submitting}>
              Fermer
            </Button>
            <Button size="sm" onClick={save} disabled={submitting}>
              {submitting ? "…" : mode === "create" ? "Save booking" : "Save changes"}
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
              placeholder="14:15"
              inputMode="numeric"
            />
          </div>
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

        {advisory?.aboveLimit && (
          <div
            style={{
              borderRadius: "var(--r-sm)",
              border: "1px solid color-mix(in srgb, var(--warn) 40%, var(--line))",
              background: "color-mix(in srgb, var(--warn) 8%, var(--bg-2))",
              padding: "8px 10px",
              fontSize: 12,
              color: "var(--warn)",
            }}
          >
            Pic projeté {advisory.projectedPeak} inv. simultanés — au-dessus de la limite indicative{" "}
            {advisory.limit}. Tu peux quand même enregistrer.
          </div>
        )}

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
        </div>

        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: guestEmail.trim() && emailValid ? "var(--fg-2)" : "var(--fg-4)" }}>
          <input
            type="checkbox"
            checked={marketingOptIn}
            disabled={!guestEmail.trim() || !emailValid}
            onChange={(e) => setMarketingOptIn(e.target.checked)}
            style={{ width: 14, height: 14, accentColor: "var(--accent)" }}
          />
          Ok pour recevoir les actualités &amp; offres
        </label>

        <div>
          <span style={labelStyle}>Canal</span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {BOOKING_CHANNELS.map((c) => (
              <PillButton key={c} active={channel === c} onClick={() => setChannel(c)}>
                {CHANNEL_LABELS_V4[c]}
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
      </div>
    </Drawer>
  );
}

/** Insert the colon as the user types: "1830" → "18:30". */
function autoColon(raw: string): string {
  const digits = raw.replace(/[^0-9]/g, "").slice(0, 4);
  if (raw.includes(":")) return raw;
  if (digits.length >= 3) return `${digits.slice(0, 2)}:${digits.slice(2)}`;
  return digits;
}
