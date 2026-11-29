/**
 * Dedicated, print/raster-safe "Entrées & Drinks" layout for JPEG + PDF export.
 * All styles are inline (no CSS vars) so the output is identical on paper,
 * in the PDF iframe and in the rasterized JPEG (same approach as WeekExportCard).
 */

import type * as React from "react";

export interface EntriesDrinksRow {
  name: string;
  entries: number;
  drinks: number;
  /** Raw Loyverse account key — used by the ticket audit drawer. */
  accountKey?: string;
}

interface Props {
  title: string; // e.g. "28 Nov 2026" or "1 – 7 Nov 2026"
  rows: EntriesDrinksRow[];
  footer: string;
}

const INK = "#0f172a";
const MUTED = "#64748b";
const HAIRLINE = "#e2e8f0";
const ACCENT = "#b45309"; // bronze, matches the dashboard KPI tint

function uptakePct(drinks: number, entries: number): string {
  if (!Number.isFinite(drinks) || !Number.isFinite(entries) || entries <= 0) return "—";
  return `${Math.round((drinks / entries) * 100)}%`;
}

export function EntriesDrinksExportCard({ title, rows, footer }: Props) {
  const totalEntries = rows.reduce((s, r) => s + r.entries, 0);
  const totalDrinks = rows.reduce((s, r) => s + r.drinks, 0);
  const cellHead: React.CSSProperties = {
    textAlign: "right",
    padding: "10px 12px",
    borderBottom: `2px solid ${INK}`,
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: "0.08em",
    textTransform: "uppercase",
    color: MUTED,
  };
  const cell: React.CSSProperties = {
    textAlign: "right",
    padding: "12px",
    borderBottom: `1px solid ${HAIRLINE}`,
    fontSize: 15,
    fontWeight: 600,
    fontVariantNumeric: "tabular-nums",
  };

  return (
    <div
      style={{
        width: 880,
        background: "#ffffff",
        color: INK,
        fontFamily: "system-ui, -apple-system, 'Segoe UI', sans-serif",
        padding: 40,
      }}
    >
      <div style={{ textAlign: "center", marginBottom: 22 }}>
        <div style={{ fontSize: 20, fontWeight: 800, letterSpacing: "0.08em" }}>CAPYBARA COFFEE</div>
        <div style={{ fontSize: 15, fontWeight: 600, color: MUTED, marginTop: 4 }}>Entrées &amp; Drinks — {title}</div>
      </div>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <th
              style={{
                ...cellHead,
                textAlign: "left",
              }}
            >
              Shop
            </th>
            <th style={cellHead}>Entrées</th>
            <th style={cellHead}>Drinks</th>
            <th style={cellHead}>Prise de boisson</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name}>
              <td style={{ ...cell, textAlign: "left", fontWeight: 700, fontSize: 14, textTransform: "capitalize" }}>
                {r.name}
              </td>
              <td style={cell}>{r.entries.toLocaleString("en-US")}</td>
              <td style={{ ...cell, color: ACCENT }}>{r.drinks.toLocaleString("en-US")}</td>
              <td style={{ ...cell, color: MUTED, fontWeight: 500 }}>{uptakePct(r.drinks, r.entries)}</td>
            </tr>
          ))}
          <tr>
            <td
              style={{
                ...cell,
                textAlign: "left",
                borderBottom: "none",
                borderTop: `2px solid ${INK}`,
                fontWeight: 800,
                textTransform: "uppercase",
                fontSize: 12,
                letterSpacing: "0.08em",
              }}
            >
              Total
            </td>
            <td style={{ ...cell, borderBottom: "none", borderTop: `2px solid ${INK}`, fontWeight: 800 }}>
              {totalEntries.toLocaleString("en-US")}
            </td>
            <td style={{ ...cell, borderBottom: "none", borderTop: `2px solid ${INK}`, fontWeight: 800, color: ACCENT }}>
              {totalDrinks.toLocaleString("en-US")}
            </td>
            <td style={{ ...cell, borderBottom: "none", borderTop: `2px solid ${INK}`, color: MUTED, fontWeight: 700 }}>
              {uptakePct(totalDrinks, totalEntries)}
            </td>
          </tr>
        </tbody>
      </table>
      <div style={{ marginTop: 22, textAlign: "center", fontSize: 11, color: MUTED }}>{footer}</div>
    </div>
  );
}
