/**
 * Shop color identity — a fixed palette of muted "mineral" pigments.
 *
 * A preset *key* (`ShopColorKey`) is the only thing stored (`locations.color`,
 * edited in Admin → Shops) or passed through components; the actual values
 * live as CSS custom properties (`--shop-c-<key>`, defined in globals.css) so
 * the light and dark themes calibrate the same pigment differently. Never
 * store or pass raw hex values.
 *
 * Rules:
 * - Identity only. These pigments never replace the semantic status colors
 *   (positive / negative / warn) — that is why there is no free color picker.
 * - Every known shop has a default pigment, so filters, tables and cards get
 *   their cue with zero configuration; a `locations.color` value overrides
 *   the default per shop.
 * - Unmatched labels resolve to no pigment at all — callers render no cue
 *   rather than a neutral one, so unknown text stays clean.
 */

import type { CSSProperties } from "react";
import { resolveShopCode, shopCodeFromSlug, type ShopCode } from "./shops";

export const SHOP_COLOR_PRESETS = [
  { key: "terracotta", label: "Terracotta" },
  { key: "coral", label: "Coral" },
  { key: "honey", label: "Honey" },
  { key: "sage", label: "Sage" },
  { key: "pine", label: "Pine" },
  { key: "ocean", label: "Ocean" },
  { key: "teal", label: "Teal" },
  { key: "indigo", label: "Indigo" },
  { key: "plum", label: "Plum" },
  { key: "rose", label: "Rose" },
] as const;

export type ShopColorKey = (typeof SHOP_COLOR_PRESETS)[number]["key"];

const PRESET_KEYS: ReadonlySet<string> = new Set(SHOP_COLOR_PRESETS.map((p) => p.key));

/** Canonical pigment per shop — used whenever `locations.color` is not set. */
export const DEFAULT_SHOP_COLORS: Record<ShopCode, ShopColorKey> = {
  phangan: "honey",
  ekkamai: "ocean",
  samui: "teal",
  silom: "indigo",
  pattaya: "terracotta",
  "chiang-mai": "plum",
  laguna: "sage",
  karon: "rose",
};

/** Validate a stored value (`locations.color`). Anything else → null (= auto). */
export function normalizeShopColor(raw: string | null | undefined): ShopColorKey | null {
  const key = raw?.trim().toLowerCase();
  return key && PRESET_KEYS.has(key) ? (key as ShopColorKey) : null;
}

/** Reference to the calibrated CSS custom property for a preset. */
export function shopColorVar(key: ShopColorKey): string {
  return `var(--shop-c-${key})`;
}

/**
 * Inline style exposing `--shop-color` so the element (and its subtree) can
 * paint shop cues (.shop-dot, .shop-pill, .shop-card). Null → no style.
 */
export function shopColorStyle(key: ShopColorKey | null | undefined): CSSProperties | null {
  return key ? ({ "--shop-color": shopColorVar(key) } as CSSProperties) : null;
}

/**
 * Pigment for a filter option / table row: the stored `locations.color`
 * wins, otherwise the canonical default for the shop resolved from its
 * display name (or slug). Null when nothing matches — callers skip the cue.
 */
export function shopColorKeyForOption(
  name: string,
  slugOrId?: string,
  stored?: string | null,
): ShopColorKey | null {
  const fromDb = normalizeShopColor(stored);
  if (fromDb) return fromDb;
  // The name may be a display name ("Chiang Mai"), free text ("BKK -
  // Ekkamai") — or a bare slug ("chiang-mai", e.g. a Loyverse account key):
  // try all three resolution paths before giving up.
  const code = resolveShopCode(name)
    ?? shopCodeFromSlug(name)
    ?? (slugOrId ? shopCodeFromSlug(slugOrId) : null);
  return code ? DEFAULT_SHOP_COLORS[code] : null;
}
