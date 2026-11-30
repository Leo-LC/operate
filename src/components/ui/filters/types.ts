export interface ShopOption {
  id: string;
  name: string;
  /**
   * Preset key from src/lib/shop-colors.ts (the stored `locations.color`).
   * Optional: the shop selects fall back to the shop's canonical pigment,
   * resolved from `name` (or `id` as a slug), so existing callers don't
   * need to pass anything.
   */
  color?: string | null;
}

export interface DateRangeValue {
  from: string;
  to: string;
}

/** Month value as `YYYY-MM`. */
export type MonthValue = string;
