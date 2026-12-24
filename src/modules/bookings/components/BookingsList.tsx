"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { DateInput } from "@/components/ui/date-input";
import { PillButton } from "@/components/ui/pill-button";
import { shopColorStyle } from "@/lib/shop-colors";
import { instantToBangkok, minutesToTime } from "@/modules/bookings/lib/time";
import { CHANNEL_LABELS_V4 } from "@/modules/bookings/lib/validation";
import type { Booking, BookingShop } from "@/modules/bookings/types";

interface Props {
  locations: BookingShop[];
  initialDate: string;
  onOpenBooking: (b: Booking) => void;
}

/**
 * Bookings list (V4 B04, management only): search guest/email/reference,
 * date range, persistent shop filter, status; stable sort by date/time.
 */
export function BookingsList({ locations, initialDate, onOpenBooking }: Props) {
  const [from, setFrom] = useState(initialDate);
  const [to, setTo] = useState(shiftDays(initialDate, 6));
  const [shopId, setShopId] = useState<string>("");
  const [status, setStatus] = useState<"" | "confirmed" | "cancelled">("");
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ from, to });
      if (shopId) params.set("location_id", shopId);
      if (status) params.set("status", status);
      if (query.trim()) params.set("q", query.trim());
      const res = await fetch(`/api/bookings?${params}`);
      const json = (await res.json().catch(() => ({}))) as { bookings?: Booking[]; error?: string };
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      setRows(json.bookings ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Chargement impossible");
    } finally {
      setLoading(false);
    }
  }, [from, to, shopId, status, query]);

  useEffect(() => {
    const t = setTimeout(() => void load(), query ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, query]);

  const shopOptions = locations.map((l) => ({ id: l.id, name: l.name, color: l.color }));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
        <DateInput value={from} onChange={(e: { target: { value: string } }) => setFrom(e.target.value)} />
        <span style={{ color: "var(--fg-4)" }}>→</span>
        <DateInput value={to} onChange={(e: { target: { value: string } }) => setTo(e.target.value)} />
        <PillButton active={shopId === ""} onClick={() => setShopId("")}>
          All shops
        </PillButton>
        {shopOptions.map((o) => (
          <PillButton
            key={o.id}
            active={shopId === o.id}
            className={o.color ? "shop-pill gap-1.5" : undefined}
            style={shopColorStyle(o.color ?? null) ?? undefined}
            onClick={() => setShopId(o.id)}
          >
            {o.color && <span className="shop-dot" aria-hidden="true" />}
            {o.name}
          </PillButton>
        ))}
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as "" | "confirmed" | "cancelled")}
          style={{
            height: 30,
            padding: "0 8px",
            borderRadius: "var(--r-sm)",
            border: "1px solid var(--line)",
            background: "var(--bg-2)",
            color: "var(--fg)",
            fontSize: 12.5,
          }}
        >
          <option value="">Tous statuts</option>
          <option value="confirmed">Confirmées</option>
          <option value="cancelled">Annulées</option>
        </select>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Invité, email, référence…"
          style={{
            width: 220,
            height: 30,
            padding: "0 10px",
            borderRadius: "var(--r-sm)",
            border: "1px solid var(--line)",
            background: "var(--bg-2)",
            color: "var(--fg)",
            fontSize: 12.5,
            outline: "none",
          }}
        />
        {(query || status || shopId || from !== initialDate) && (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setStatus("");
              setShopId("");
              setFrom(initialDate);
              setTo(shiftDays(initialDate, 6));
            }}
            style={{ background: "none", border: "none", color: "var(--fg-4)", fontSize: 12, cursor: "pointer" }}
          >
            Réinitialiser
          </button>
        )}
      </div>

      <div style={{ border: "1px solid var(--line)", borderRadius: "var(--r-lg)", background: "var(--surface)", overflow: "hidden" }}>
        {loading ? (
          <p style={{ fontSize: 12, color: "var(--fg-4)", padding: 12 }}>Chargement…</p>
        ) : rows.length === 0 ? (
          <p style={{ fontSize: 12.5, color: "var(--fg-4)", padding: 12 }}>
            {query || status || shopId ? "Aucun résultat pour ces filtres." : "Aucune réservation sur la période."}
          </p>
        ) : (
          rows.map((b) => {
            const s = instantToBangkok(b.starts_at);
            const loc = locations.find((l) => l.id === b.location_id);
            const cancelled = b.status === "cancelled";
            return (
              <button
                key={b.id}
                type="button"
                onClick={() => onOpenBooking(b)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  width: "100%",
                  textAlign: "left",
                  padding: "9px 12px",
                  borderBottom: "1px solid var(--line)",
                  background: "transparent",
                  cursor: "pointer",
                  opacity: cancelled ? 0.55 : 1,
                }}
              >
                <span style={{ fontSize: 12, color: "var(--fg-3)", fontVariantNumeric: "tabular-nums", width: 120, flexShrink: 0 }}>
                  {shortDate(s.date)} {minutesToTime(s.minutes)}–{minutesToTime(s.minutes + b.duration_minutes)}
                </span>
                <span className="shop-dot" style={shopColorStyle(loc?.color ?? null) ?? undefined} aria-hidden="true" />
                <span style={{ fontSize: 12, color: "var(--fg-3)", width: 90, flexShrink: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {loc?.name}
                </span>
                <span style={{ fontSize: 13, fontWeight: 500, color: "var(--fg)", flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", textDecoration: cancelled ? "line-through" : "none" }}>
                  {b.guest_name}
                  {b.reference && (
                    <span style={{ fontSize: 10.5, color: "var(--fg-4)", marginLeft: 8, fontVariantNumeric: "tabular-nums" }}>
                      {b.reference}
                    </span>
                  )}
                  {!b.guest_email && (
                    <span
                      aria-hidden="true"
                      title="Sans email — pas de confirmation possible"
                      style={{ display: "inline-block", width: 7, height: 7, borderRadius: 99, background: "var(--warn)", marginLeft: 7, verticalAlign: "middle" }}
                    />
                  )}
                </span>
                <span style={{ fontSize: 12, color: "var(--fg-3)", fontVariantNumeric: "tabular-nums", flexShrink: 0 }}>{b.party_size} p.</span>
                <span style={{ fontSize: 11, color: "var(--fg-4)", flexShrink: 0, width: 84, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {CHANNEL_LABELS_V4[b.channel]}
                </span>
                {cancelled && (
                  <span style={{ fontSize: 10.5, color: "var(--bad)", border: "1px solid var(--bad)", borderRadius: "var(--r-pill)", padding: "1px 8px", flexShrink: 0 }}>
                    annulée
                  </span>
                )}
              </button>
            );
          })
        )}
      </div>
      <p style={{ fontSize: 11, color: "var(--fg-4)" }}>
        Heures locales Bangkok (24 h) · walk-ins exclus de toutes les métriques
      </p>
    </div>
  );
}

function shortDate(d: string): string {
  return new Date(`${d}T12:00:00Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
}
function shiftDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
