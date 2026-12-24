"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { shopColorStyle } from "@/lib/shop-colors";
import type { BookingSettings, BookingShop } from "@/modules/bookings/types";

interface Props {
  locations: BookingShop[];
  settings: BookingSettings[];
  onSaved: (settings: BookingSettings[]) => void;
}

/**
 * Shop booking settings (V4 B15, management only): indicative limit per shop
 * (nullable = unknown), fixed 30-minute visit length, calendar connection
 * health. Capacity is advisory only and changes are audited.
 */
export function BookingsSettings({ locations, settings, onSaved }: Props) {
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const hydratedRef = useRef(false);

  useEffect(() => {
    if (hydratedRef.current) return;
    const next: Record<string, string> = {};
    for (const l of locations) {
      const value = settings.find((s) => s.location_id === l.id)?.capacity_warning;
      next[l.id] = value === null || value === undefined ? "" : String(value);
    }
    setDraft(next);
    hydratedRef.current = true;
  }, [locations, settings]);

  async function save(locationId: string, raw: string) {
    const value = raw.trim() === "" ? null : Number(raw.trim());
    if (raw.trim() !== "" && (!Number.isInteger(value) || (value as number) < 1)) {
      toast.error("Positive whole number, or empty for unknown");
      return;
    }
    setSaving(locationId);
    try {
      const res = await fetch("/api/bookings/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ location_id: locationId, capacity_warning: value }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      toast.success("Saved");
      const refreshed = await fetch("/api/bookings/settings").then((r) => r.json());
      onSaved((refreshed.settings ?? []) as BookingSettings[]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save");
    } finally {
      setSaving(null);
    }
  }

  return (
    <div className="bk-panel">
      <div className="bk-panel-title">
        <h2>Shop booking settings</h2>
        <span className="bk-muted">Management only</span>
      </div>
      <div className="bk-tablewrap">
        <div style={{ display: "grid", gridTemplateColumns: "1.1fr 1fr 1fr 1fr", gap: 12, padding: "10px 16px", borderBottom: "1px solid var(--line)", fontSize: 11.5, color: "var(--fg-3)", background: "var(--surface-2)" }}>
          <span>Shop</span>
          <span>Indicative limit</span>
          <span>Visit length</span>
          <span>Calendar connection</span>
        </div>
        {locations.map((l) => (
          <div key={l.id} className="bk-settingsrow">
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 550 }}>
              <span className="bk-dot" style={shopColorStyle(l.color) ?? undefined} aria-hidden="true" />
              {l.name}
            </span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
              <input
                className="bk-input"
                style={{ width: 85 }}
                type="number"
                min={1}
                placeholder="—"
                value={draft[l.id] ?? ""}
                aria-label={`Indicative limit for ${l.name}`}
                onChange={(e) => setDraft((d) => ({ ...d, [l.id]: e.target.value }))}
                onBlur={(e) => {
                  const original = String(settings.find((s) => s.location_id === l.id)?.capacity_warning ?? "");
                  if (e.target.value !== original) void save(l.id, e.target.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                }}
                disabled={saving === l.id}
              />
              <span style={{ fontSize: 12, color: "var(--fg-3)" }}>guests</span>
            </span>
            <span style={{ fontFamily: '"JetBrains Mono", ui-monospace, monospace', fontVariantNumeric: "tabular-nums" }}>30 min</span>
            <span className="bk-pill">Not linked</span>
          </div>
        ))}
        <div className="bk-panel-foot">
          <span>Capacity is advisory — never a booking rejection. Calendar connection arrives with the integration phase.</span>
        </div>
      </div>
    </div>
  );
}
