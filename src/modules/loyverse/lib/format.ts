/**
 * Shared display formatters for the Loyverse dashboard components.
 * Values are presentation-only — no rounding of stored data.
 */

export function fmtTHB(n: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "THB", maximumFractionDigits: 0 }).format(n);
}

export function fmtInt(n: number) {
  return new Intl.NumberFormat("en-US").format(Math.round(n));
}

/** Share of `part` in `total`, one decimal ("18.7%"). Defensive on degenerate totals. */
export function fmtPct(part: number, total: number) {
  if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0) return "0%";
  return `${((part / total) * 100).toFixed(1)}%`;
}
