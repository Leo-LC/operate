"use client";

import * as React from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { fmtTHB, fmtPct } from "../lib/format";

export type PaymentDonutDatum = {
  label: string;
  value: number;
  /** CSS color for the arc, the legend dot and the tooltip text. */
  color: string;
};

/**
 * Share-of-total donut ("wheel") for the payment mix, total in the center.
 *
 * The arc colors are payment-method identities reused from the Reports module
 * (cash = `--good`, scan = `--info` neutral, card = `--bronze`): they say
 * *which* money stream a slice is, they are not index-assigned decoration.
 * That is what lets a donut live here while DESIGN.md forbids decorative
 * multi-colour chart series. Every figure stays readable as text in the
 * legend, so color never carries the data alone.
 *
 * `height` sizes the ring for its zone; the legend block is width-capped so
 * the amount of each method stays adjacent to its label instead of being
 * spread across a wide card (which breaks the label↔figure association on
 * tablet/mobile).
 */
export function PaymentDonut({ data, height = 190 }: { data: PaymentDonutDatum[]; height?: number }) {
  const total = data.reduce((s, d) => s + d.value, 0);
  if (total === 0) {
    return <div className="py-6 text-center text-sm text-[var(--fg-4)]">No data</div>;
  }
  const arcs = data.filter((d) => d.value > 0);
  // Ring proportions from the canonical 190px design (inner 62 / outer 88).
  const innerRadius = Math.round(height * 0.326);
  const outerRadius = Math.round(height * 0.463);

  return (
    /* Wheel on top, figures under it: the ring is the anchor and the legend
       reads like a caption. The legend is content-width — a compact grid, not
       a space-between spread — so a label never detaches from its amount. */
    <div className="flex w-full flex-col items-center gap-3">
      <div
        className="relative w-full"
        style={{ height }}
        role="img"
        aria-label={`Payment mix: ${data.map((d) => `${d.label} ${fmtTHB(d.value)} (${fmtPct(d.value, total)})`).join(", ")}`}
      >
        {arcs.length > 1 ? (
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={arcs}
                dataKey="value"
                nameKey="label"
                innerRadius={innerRadius}
                outerRadius={outerRadius}
                paddingAngle={2}
                startAngle={90}
                endAngle={-270}
                strokeWidth={0}
                isAnimationActive={false}
              >
                {arcs.map((d) => (
                  <Cell key={d.label} fill={d.color} />
                ))}
              </Pie>
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload?.[0]) return null;
                  const d = payload[0].payload as PaymentDonutDatum;
                  return (
                    <div className="rounded-md border border-[var(--line)] bg-[var(--surface)] px-3 py-2 shadow-md">
                      <div className="text-xs font-medium text-[var(--fg)]">{d.label}</div>
                      <div className="font-mono text-xs tabular-nums text-[var(--fg-2)]">
                        {fmtTHB(d.value)} · {fmtPct(d.value, total)}
                      </div>
                    </div>
                  );
                }}
              />
            </PieChart>
          </ResponsiveContainer>
        ) : (
          /* A single method fills the whole ring: draw the annulus directly so
             a 100% share never renders as a degenerate zero-angle sector. */
          <svg viewBox={`0 0 ${height} ${height}`} className="h-full w-full">
            <circle
              cx={height / 2}
              cy={height / 2}
              r={height * 0.3947}
              fill="none"
              stroke={arcs[0].color}
              strokeWidth={height * 0.1368}
            />
          </svg>
        )}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-[10px] font-medium uppercase tracking-wide text-[var(--fg-4)]">Total</span>
          <span className="font-mono text-sm font-semibold tabular-nums text-[var(--fg)]">{fmtTHB(total)}</span>
        </div>
      </div>

      {/* Content-width grid, not a space-between spread: the label stays glued
          to its amount (icon · label | amount | share), columns auto-size to
          the longest value, and every row aligns on the same three columns. */}
      <div className="grid w-fit grid-cols-[auto_auto_auto] items-center gap-x-3 gap-y-1.5">
        {data.map((d) => (
          <React.Fragment key={d.label}>
            <span className="flex min-w-0 items-center gap-2 text-xs text-[var(--fg-3)]">
              <span className="size-2 shrink-0 rounded-full" style={{ background: d.color }} aria-hidden="true" />
              {d.label}
            </span>
            <span className="whitespace-nowrap font-mono text-xs tabular-nums text-[var(--fg-2)]">
              {fmtTHB(d.value)}
            </span>
            <span className="w-11 whitespace-nowrap text-right font-mono text-[10px] tabular-nums text-[var(--fg-4)]">
              {fmtPct(d.value, total)}
            </span>
          </React.Fragment>
        ))}
      </div>
    </div>
  );
}
