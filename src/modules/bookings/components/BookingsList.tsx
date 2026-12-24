"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { toast } from "sonner";
import { shopColorStyle } from "@/lib/shop-colors";
import { instantToBangkok, minutesToTime } from "@/modules/bookings/lib/time";
import { CHANNEL_LABELS_V4 } from "@/modules/bookings/lib/validation";
import { fmtDay, fmtDayLong, weekStart } from "@/modules/bookings/components/BookingCalendar";
import type { Booking, BookingShop } from "@/modules/bookings/types";

interface Props {
  locations: BookingShop[];
  initialDate: string;
  onOpenBooking: (b: Booking) => void;
}

/**
 * Bookings list (V4 B04, management only): one anchored date with a 7-day
 * range, search name/email/reference, shop + status selects, stable sort by
 * visit time.
 */
export function BookingsList({ locations, initialDate, onOpenBooking }: Props) {
  const [anchor, setAnchor] = useState(initialDate);
  const [shopId, setShopId] = useState("");
  const [status, setStatus] = useState("");
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<Booking[] | null>(null);

  const from = weekStart(anchor);
  const to = shiftDays(from, 6);

  const load = useCallback(async () => {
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
      toast.error(err instanceof Error ? err.message : "Could not load bookings");
      setRows([]);
    }
  }, [from, to, shopId, status, query]);

  useEffect(() => {
    const t = setTimeout(() => void load(), query ? 250 : 0);
    return () => clearTimeout(t);
  }, [load, query]);

  const filtersDirty = query.trim() !== "" || status !== "" || shopId !== "" || anchor !== initialDate;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="bk-toolbar">
        <div className="bk-cluster">
          <button className="bk-arrow-btn" aria-label="Previous week" onClick={() => setAnchor(shiftDays(anchor, -7))}>
            <ChevronLeftIcon size={14} />
          </button>
          <button className="bk-range-button" onClick={() => setAnchor(initialDate)} title="Back to today">
            <strong>{fmtDayLong(anchor)}</strong>
          </button>
          <button className="bk-arrow-btn" aria-label="Next week" onClick={() => setAnchor(shiftDays(anchor, 7))}>
            <ChevronRightIcon size={14} />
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
          <select className="bk-select" style={{ width: 150 }} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
            <option value="">All statuses</option>
            <option value="confirmed">Confirmed</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <input
          className="bk-input"
          style={{ maxWidth: 300 }}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search name, email or reference"
          aria-label="Search bookings"
        />
        <span style={{ fontSize: 11.5, color: "var(--fg-3)" }}>
          7-day range · {fmtDay(from)} – {fmtDay(to)}
        </span>
        {filtersDirty && (
          <button
            className="bk-btn"
            style={{ marginLeft: "auto" }}
            onClick={() => {
              setQuery("");
              setStatus("");
              setShopId("");
              setAnchor(initialDate);
            }}
          >
            Clear filters
          </button>
        )}
      </div>

      <div className="bk-panel">
        <div className="bk-panel-title">
          <h2>{rows?.length ?? 0} bookings</h2>
          <span className="bk-muted">Sorted by visit time</span>
        </div>
        <div className="bk-tablewrap">
          {rows === null ? (
            <div className="bk-empty">
              <p style={{ margin: 0 }}>Loading…</p>
            </div>
          ) : rows.length === 0 ? (
            <div className="bk-empty">
              <h2>{query || status || shopId ? "No bookings match the filters" : "No bookings this week"}</h2>
              <p style={{ margin: 0, fontSize: 12 }}>
                {query || status || shopId ? "Try clearing the filters." : "Bookings will appear here as they are created."}
              </p>
            </div>
          ) : (
            <table className="bk-table">
              <thead>
                <tr>
                  <th>Date / time</th>
                  <th>Guest</th>
                  <th>Shop</th>
                  <th>Guests</th>
                  <th>Channel</th>
                  <th>Booking</th>
                  <th>Calendar</th>
                  <th>Email</th>
                  <th aria-label="Open" />
                </tr>
              </thead>
              <tbody>
                {rows.map((b) => {
                  const s = instantToBangkok(b.starts_at);
                  const loc = locations.find((l) => l.id === b.location_id);
                  const cancelled = b.status === "cancelled";
                  return (
                    <tr key={b.id} data-clickable="true" onClick={() => onOpenBooking(b)}>
                      <td>
                        <div className="bk-cell-main" style={{ fontFamily: '"JetBrains Mono", ui-monospace, monospace', fontVariantNumeric: "tabular-nums" }}>
                          {minutesToTime(s.minutes)}
                        </div>
                        <div className="bk-cell-sub" style={{ fontFamily: "inherit" }}>{fmtDay(s.date)}</div>
                      </td>
                      <td>
                        <div className="bk-cell-main" style={{ textDecoration: cancelled ? "line-through" : "none" }}>{b.guest_name}</div>
                        <div className="bk-cell-sub">{b.reference ?? "—"}</div>
                      </td>
                      <td>
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                          <span className="bk-dot" style={shopColorStyle(loc?.color ?? null) ?? undefined} aria-hidden="true" />
                          {loc?.name ?? b.location_id}
                        </span>
                      </td>
                      <td style={{ fontVariantNumeric: "tabular-nums" }}>{b.party_size}</td>
                      <td>{CHANNEL_LABELS_V4[b.channel]}</td>
                      <td>
                        <span className={`bk-pill ${cancelled ? "bad" : "good"}`}>{cancelled ? "Cancelled" : "Confirmed"}</span>
                      </td>
                      <td>
                        <span className="bk-pill">Not linked</span>
                      </td>
                      <td>{b.guest_email ? <span className="bk-pill">Not sent</span> : <span className="bk-pill">None</span>}</td>
                      <td style={{ color: "var(--fg-4)" }}>
                        <ChevronRightIcon size={14} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
      <p style={{ fontSize: 11, color: "var(--fg-4)", margin: 0 }}>
        Times are Bangkok local (24 h) · walk-ins are not recorded as bookings
      </p>
    </div>
  );
}

function shiftDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
