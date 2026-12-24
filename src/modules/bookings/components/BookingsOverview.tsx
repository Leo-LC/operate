"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { toast } from "sonner";
import { shopColorStyle } from "@/lib/shop-colors";
import { instantToBangkok } from "@/modules/bookings/lib/time";
import { connectedGroups } from "@/modules/bookings/lib/groups";
import type { BookingLike } from "@/modules/bookings/lib/groups";
import { fmtDay, fmtDayLong, weekStart } from "@/modules/bookings/components/BookingCalendar";
import type { Booking, BookingShop } from "@/modules/bookings/types";

interface Props {
  locations: BookingShop[];
  initialDate: string;
  onDrill: () => void;
}

/**
 * Management overview (V4 B14): four KPIs over a 7-day visit period, booked
 * guests by shop (exact totals, shop-colored bars), Needs attention summary
 * and customer capture. Confirmed only; walk-ins never included; no revenue
 * or attendance estimates.
 */
export function BookingsOverview({ locations, initialDate, onDrill }: Props) {
  const [anchor, setAnchor] = useState(initialDate);
  const [shopId, setShopId] = useState("");
  const [rows, setRows] = useState<Booking[] | null>(null);

  const from = weekStart(anchor);
  const to = shiftDays(from, 6);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/bookings?from=${from}&to=${to}`);
      const json = (await res.json().catch(() => ({}))) as { bookings?: Booking[]; error?: string };
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      setRows(json.bookings ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not load the overview");
      setRows([]);
    }
  }, [from, to]);

  useEffect(() => {
    void load();
  }, [load]);

  const stats = useMemo(() => {
    const confirmed = (rows ?? []).filter((b) => b.status === "confirmed" && (!shopId || b.location_id === shopId));
    const guests = confirmed.reduce((s, b) => s + b.party_size, 0);
    const withEmail = confirmed.filter((b) => b.guest_email).length;
    const optedIn = confirmed.filter((b) => b.customers?.customer_consents?.[0]?.status === "granted").length;
    const byShop = locations.map((l) => {
      const shopRows = confirmed.filter((b) => b.location_id === l.id);
      const byDay = new Map<string, BookingLike[]>();
      for (const b of shopRows) {
        const s = instantToBangkok(b.starts_at);
        const src: BookingLike = { id: b.id, startMin: s.minutes, endMin: s.minutes + b.duration_minutes, partySize: b.party_size, status: b.status };
        const key = s.date;
        const list = byDay.get(key) ?? [];
        list.push(src);
        byDay.set(key, list);
      }
      let peak = 0;
      for (const [, dayRows] of Array.from(byDay.entries())) {
        for (const g of connectedGroups(dayRows)) peak = Math.max(peak, g.peakGuests);
      }
      return {
        shop: l,
        bookings: shopRows.length,
        guests: shopRows.reduce((s, b) => s + b.party_size, 0),
        peak,
      };
    });
    return {
      bookings: confirmed.length,
      guests,
      email: `${withEmail}/${confirmed.length}`,
      byShop: [...byShop].sort((a, b) => b.guests - a.guests),
      maxGuests: Math.max(1, ...byShop.map((s) => s.guests)),
      optedIn,
    };
  }, [rows, shopId, locations]);

  return (
    <div>
      <div className="bk-toolbar">
        <div className="bk-cluster">
          <button className="bk-arrow-btn" aria-label="Previous week" onClick={() => setAnchor(shiftDays(anchor, -7))}>
            <ChevronLeftIcon />
          </button>
          <button className="bk-range-button" onClick={() => setAnchor(initialDate)} title="Back to today">
            <strong>{fmtDayLong(anchor)}</strong>
          </button>
          <button className="bk-arrow-btn" aria-label="Next week" onClick={() => setAnchor(shiftDays(anchor, 7))}>
            <ChevronRightIcon />
          </button>
        </div>
        <div className="bk-cluster">
          <select className="bk-select" style={{ width: 140 }} value={shopId} onChange={(e) => setShopId(e.target.value)} aria-label="Shop">
            <option value="">All shops</option>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
          <span style={{ fontSize: 11.5, color: "var(--fg-3)" }}>7-day visit period · {fmtDay(from)} – {fmtDay(to)}</span>
        </div>
      </div>

      {rows === null ? (
        <div className="bk-panel">
          <div className="bk-empty">
            <p style={{ margin: 0 }}>Loading…</p>
          </div>
        </div>
      ) : (
        <>
          <div className="bk-kpis">
            <div className="bk-kpi">
              <div className="label">Confirmed bookings</div>
              <div className="value">{stats.bookings}</div>
              <div className="meta">Selected dates &amp; shops</div>
            </div>
            <div className="bk-kpi">
              <div className="label">Booked guests</div>
              <div className="value">{stats.guests}</div>
              <div className="meta">Walk-ins excluded</div>
            </div>
            <div className="bk-kpi">
              <div className="label">Email provided</div>
              <div className="value">{stats.email}</div>
              <div className="meta">Confirmed bookings</div>
            </div>
            <div className="bk-kpi">
              <div className="label">Needs attention</div>
              <div className="value">0</div>
              <div className="meta">Sync, email &amp; review start with integrations</div>
            </div>
          </div>

          <div className="bk-split">
            <div className="bk-panel">
              <div className="bk-panel-title">
                <h2>Booked guests by shop</h2>
                <span className="bk-muted">Guests · bookings</span>
              </div>
              {stats.byShop.map(({ shop, bookings: count, guests: g }) => (
                <button
                  key={shop.id}
                  className="bk-barrow"
                  style={{ background: "transparent", border: "0", cursor: "pointer", width: "100%", textAlign: "left", borderBottom: "1px solid var(--line)" }}
                  onClick={onDrill}
                  title="Open the filtered list"
                >
                  <span className="bk-shopname">
                    <span className="bk-dot" style={shopColorStyle(shop.color) ?? undefined} aria-hidden="true" />
                    {shop.name}
                  </span>
                  <span className="bk-bartrack">
                    <span className="bk-barfill" style={{ width: `${Math.round((g / stats.maxGuests) * 100)}%`, ...shopColorStyle(shop.color) }} />
                  </span>
                  <span className="bk-num">{g}</span>
                  <span className="bk-num">{count}</span>
                </button>
              ))}
              <div className="bk-panel-foot">
                <span>Confirmed reservations only · no attendance or revenue estimate</span>
              </div>
            </div>

            <div className="bk-stack">
              <div className="bk-panel">
                <div className="bk-panel-title">
                  <h2>Needs attention</h2>
                </div>
                <div className="bk-empty" style={{ padding: "26px 18px" }}>
                  <p style={{ margin: 0, fontSize: 12 }}>
                    Nothing needs attention. Sync, email and review incidents appear here once integrations are connected.
                  </p>
                </div>
              </div>
              <div className="bk-panel">
                <div className="bk-panel-title">
                  <h2>Customer capture</h2>
                  <span className="bk-muted">Confirmed bookings</span>
                </div>
                <div className="bk-barrow" style={{ gridTemplateColumns: "1fr auto" }}>
                  <span className="bk-shopname">Email provided</span>
                  <span className="bk-num">{stats.email}</span>
                </div>
                <div className="bk-barrow" style={{ gridTemplateColumns: "1fr auto", borderBottom: 0 }}>
                  <span className="bk-shopname">Opted in to news &amp; offers</span>
                  <span className="bk-num">{stats.optedIn}</span>
                </div>
                <div className="bk-panel-foot">
                  <span>Booking-level counts · consent recorded only when the guest explicitly agreed</span>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function shiftDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
