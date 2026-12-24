"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { shopColorStyle } from "@/lib/shop-colors";
import type { BookingSettings, BookingShop } from "@/modules/bookings/types";

interface Props {
  locations: BookingShop[];
  settings: BookingSettings[];
  onSaved: (settings: BookingSettings[]) => void;
}

/**
 * Settings (V4 B15, management only): indicative per-shop capacity, fixed
 * 30-minute visit rule (read-only), integration health placeholder until the
 * Calendar/email phase. Capacity is advisory only and audited on change.
 */
export function BookingsSettings({ locations, settings, onSaved }: Props) {
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<string | null>(null);

  useEffect(() => {
    const next: Record<string, string> = {};
    for (const l of locations) {
      const value = settings.find((s) => s.location_id === l.id)?.capacity_warning;
      next[l.id] = value === null || value === undefined ? "" : String(value);
    }
    setDraft(next);
  }, [locations, settings]);

  async function save(locationId: string) {
    const raw = draft[locationId]?.trim();
    const value = raw === "" ? null : Number(raw);
    if (raw !== "" && (!Number.isInteger(value) || (value as number) < 1)) {
      return toast.error("Entier positif ou vide (= inconnue)");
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
      toast.success("Limite indicative enregistrée");
      const refreshed = await fetch("/api/bookings/settings").then((r) => r.json());
      onSaved((refreshed.settings ?? []) as BookingSettings[]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Échec de l'enregistrement");
    } finally {
      setSaving(null);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ border: "1px solid var(--line)", borderRadius: "var(--r-lg)", background: "var(--surface)", padding: 14 }}>
        <div style={{ fontSize: 12.5, fontWeight: 500, color: "var(--fg-2)", marginBottom: 4 }}>
          Limite indicative par shop
        </div>
        <div style={{ fontSize: 11.5, color: "var(--fg-4)", marginBottom: 12 }}>
          Pic d’invités simultanés au-delà duquel la UI prévient. Jamais bloquant. Vide = inconnue.
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {locations.map((l) => (
            <div key={l.id} style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span
                className="shop-pill"
                style={{ display: "inline-flex", alignItems: "center", gap: 6, ...shopColorStyle(l.color) }}
              >
                <span className="shop-dot" aria-hidden="true" />
                {l.name}
              </span>
              <input
                type="number"
                min={1}
                value={draft[l.id] ?? ""}
                onChange={(e) => setDraft((d) => ({ ...d, [l.id]: e.target.value }))}
                placeholder="—"
                style={{
                  width: 90,
                  height: 30,
                  padding: "0 8px",
                  borderRadius: "var(--r-sm)",
                  border: "1px solid var(--line)",
                  background: "var(--bg-2)",
                  color: "var(--fg)",
                  fontSize: 12.5,
                  outline: "none",
                }}
              />
              <Button variant="outline" size="sm" disabled={saving === l.id} onClick={() => save(l.id)}>
                {saving === l.id ? "…" : "Enregistrer"}
              </Button>
            </div>
          ))}
        </div>
      </div>

      <div style={{ border: "1px solid var(--line)", borderRadius: "var(--r-lg)", background: "var(--surface)", padding: 14 }}>
        <div style={{ fontSize: 12.5, fontWeight: 500, color: "var(--fg-2)", marginBottom: 4 }}>
          Règles fixes
        </div>
        <div style={{ fontSize: 12, color: "var(--fg-2)" }}>
          Visite de 30 minutes (non modifiable) · réservations 09:00–21:00 Bangkok, dernier départ 20:30 ·
          chevauchements autorisés et visibles.
        </div>
      </div>

      <div style={{ border: "1px solid var(--line)", borderRadius: "var(--r-lg)", background: "var(--surface)", padding: 14 }}>
        <div style={{ fontSize: 12.5, fontWeight: 500, color: "var(--fg-2)", marginBottom: 4 }}>
          Intégrations
        </div>
        <div style={{ fontSize: 12, color: "var(--fg-4)" }}>
          Santé de la connexion Google Calendar et sync — à venir avec la phase Calendar (bidirectionnelle).
        </div>
      </div>
    </div>
  );
}
