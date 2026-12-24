"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { DateInput } from "@/components/ui/date-input";
import { PillButton } from "@/components/ui/pill-button";
import { shopColorStyle } from "@/lib/shop-colors";
import { instantToBangkok } from "@/modules/bookings/lib/time";
import { connectedGroups, type BookingLike } from "@/modules/bookings/lib/groups";
import type { Booking, BookingShop } from "@/modules/bookings/types";

interface Props {
  locations: BookingShop[];
  initialDate: string;
  onDrill: (shopId: string, from: string, to: string) => void;
}

/**
 * Management overview (V4 B14): four compact KPIs, guests-by-shop chart with
 * exact totals, no speculative revenue. Booked-guest counts count confirmed
 * visits by Bangkok visit date; walk-ins are never included.
 */
export function BookingsOverview({ locations, initialDate, onDrill }: Props) {
  const [from, setFrom] = useState(`${initialDate.slice(0, 7)}-01`);
  const [to, setTo] = useState(shiftDays(`${initialDate.slice(0, 7)}-01`, 60));
  const [shopId, setShopId] = useState("");
  const [rows, setRows] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ from, to });
      const res = await fetch(`/api/bookings?${params}`);
      const json = (await res.json().catch(() => ({}))) as { bookings?: Booking[]; error?: string };
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      setRows(json.bookings ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Chargement impossible");
    } finally {
      setLoading(false);
    }
  }, [from, to]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(
    () => rows.filter((b) => (shopId ? b.location_id === shopId : true)),
    [rows, shopId],
  );

  const stats = useMemo(() => {
    const confirmed = filtered.filter((b) => b.status === "confirmed");
    const guests = confirmed.reduce((s, b) => s + b.party_size, 0);
    const withEmail = confirmed.filter((b) => b.guest_email).length;
    // Peak simultaneous guests per shop, over the whole period (per day).
    const perDayPeak = new Map<string, number>();
    for (const shop of locations) {
      const shopRows = confirmed.filter((b) => b.location_id === shop.id);
      const byDay = new Map<string, typeof shopRows>();
      for (const b of shopRows) {
        const d = instantToBangkok(b.starts_at).date;
        const list = byDay.get(d) ?? [];
        list.push(b);
        byDay.set(d, list);
      }
      let peak = 0;
      for (const [, dayRows] of Array.from(byDay.entries())) {
        const sources = dayRows.map(
          (b): BookingLike => {
            const s = instantToBangkok(b.starts_at);
            return { id: b.id, startMin: s.minutes, endMin: s.minutes + b.duration_minutes, partySize: b.party_size, status: b.status };
          },
        );
        for (const g of connectedGroups(sources)) peak = Math.max(peak, g.peakGuests);
      }
      perDayPeak.set(shop.id, peak);
    }
    return {
      bookings: confirmed.length,
      guests,
      emailCoverage: confirmed.length > 0 ? Math.round((withEmail / confirmed.length) * 100) : 0,
      cancelled: filtered.filter((b) => b.status === "cancelled").length,
      byShop: locations
        .map((l) => ({
          shop: l,
          bookings: confirmed.filter((b) => b.location_id === l.id).length,
          guests: confirmed.filter((b) => b.location_id === l.id).reduce((s, b) => s + b.party_size, 0),
          peak: perDayPeak.get(l.id) ?? 0,
        }))
        .sort((a, b) => b.guests - a.guests),
      maxGuests: Math.max(1, ...locations.map((l) => confirmed.filter((b) => b.location_id === l.id).reduce((s, b) => s + b.party_size, 0))),
    };
  }, [filtered, locations]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
        <DateInput value={from} onChange={(e: { target: { value: string } }) => setFrom(e.target.value)} />
        <span style={{ color: "var(--fg-4)" }}>→</span>
        <DateInput value={to} onChange={(e: { target: { value: string } }) => setTo(e.target.value)} />
        <PillButton active={shopId === ""} onClick={() => setShopId("")}>
          All shops
        </PillButton>
        {locations.map((l) => (
          <PillButton
            key={l.id}
            active={shopId === l.id}
            className="shop-pill gap-1.5"
            style={shopColorStyle(l.color) ?? undefined}
            onClick={() => setShopId(l.id)}
          >
            <span className="shop-dot" aria-hidden="true" />
            {l.name}
          </PillButton>
        ))}
      </div>

      {loading ? (
        <p style={{ fontSize: 12, color: "var(--fg-4)" }}>Chargement…</p>
      ) : (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 10 }}>
            <Kpi label="Réservations confirmées" value={String(stats.bookings)} />
            <Kpi label="Invités réservés" value={String(stats.guests)} sub="walk-ins exclus" />
            <Kpi label="Couverture email" value={`${stats.emailCoverage}%`} sub="résas confirmées avec email" />
            <Kpi label="Annulées" value={String(stats.cancelled)} sub="sur la période" />
          </div>

          <div style={{ border: "1px solid var(--line)", borderRadius: "var(--r-lg)", background: "var(--surface)", padding: 14 }}>
            <div style={{ fontSize: 12.5, fontWeight: 500, color: "var(--fg-2)", marginBottom: 10 }}>
              Invités réservés par shop — clique pour ouvrir la liste filtrée
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {stats.byShop.map(({ shop, bookings: count, guests: g, peak }) => (
                <button
                  key={shop.id}
                  type="button"
                  onClick={() => onDrill(shop.id, from, to)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    background: "transparent",
                    border: "none",
                    padding: 0,
                    cursor: "pointer",
                    textAlign: "left",
                  }}
                >
                  <span style={{ fontSize: 11.5, color: "var(--fg-3)", width: 88, flexShrink: 0, display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <span className="shop-dot" style={shopColorStyle(shop.color) ?? undefined} aria-hidden="true" />
                    {shop.name}
                  </span>
                  <span
                    style={{
                      height: 14,
                      borderRadius: "var(--r-sm)",
                      background: "color-mix(in srgb, var(--shop-color) 45%, var(--surface))",
                      width: `${Math.round((g / stats.maxGuests) * 100)}%`,
                      minWidth: g > 0 ? 4 : 0,
                      ...shopColorStyle(shop.color),
                    }}
                  />
                  <span style={{ fontSize: 11.5, color: "var(--fg-2)", fontVariantNumeric: "tabular-nums", flexShrink: 0 }}>
                    {g} inv. · {count} résa · pic {peak}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function Kpi({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div style={{ border: "1px solid var(--line)", borderRadius: "var(--r-lg)", background: "var(--surface)", padding: "10px 12px" }}>
      <div style={{ fontSize: 11, color: "var(--fg-4)" }}>{label}</div>
      <div style={{ fontSize: 24, fontWeight: 600, color: "var(--fg)", fontVariantNumeric: "tabular-nums" }}>{value}</div>
      {sub && <div style={{ fontSize: 10.5, color: "var(--fg-4)" }}>{sub}</div>}
    </div>
  );
}

function shiftDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
