import { describe, expect, it } from "vitest";
import {
  DEFAULT_SHOP_COLORS,
  SHOP_COLOR_PRESETS,
  normalizeShopColor,
  shopColorKeyForOption,
  shopColorVar,
} from "./shop-colors";
import { SHOP_CODES } from "./shops";

describe("shop colors", () => {
  it("gives every known shop a distinct default pigment", () => {
    const defaults = SHOP_CODES.map((code) => DEFAULT_SHOP_COLORS[code]);
    expect(defaults.every(Boolean)).toBe(true);
    expect(new Set(defaults).size).toBe(SHOP_CODES.length);
  });

  it("validates stored values and rejects everything else", () => {
    expect(normalizeShopColor(" Ocean ")).toBe("ocean");
    expect(normalizeShopColor("ocean")).toBe("ocean");
    expect(normalizeShopColor("#ff0000")).toBeNull();
    expect(normalizeShopColor("fluo")).toBeNull();
    expect(normalizeShopColor("")).toBeNull();
    expect(normalizeShopColor(null)).toBeNull();
    expect(normalizeShopColor(undefined)).toBeNull();
  });

  it("exposes pigments as CSS custom property references", () => {
    expect(shopColorVar("sage")).toBe("var(--shop-c-sage)");
    expect(SHOP_COLOR_PRESETS.length).toBeGreaterThanOrEqual(10);
  });

  it("lets the stored color win over the name-based default", () => {
    expect(shopColorKeyForOption("Phangan", "phangan", "ocean")).toBe("ocean");
  });

  it("falls back to the canonical default resolved from free text or slug", () => {
    expect(shopColorKeyForOption("Capybara Coffee Ekkamai")).toBe("ocean");
    expect(shopColorKeyForOption("chiang mai")).toBe("plum");
    expect(shopColorKeyForOption("Koh Samui", "samui")).toBe("teal");
  });

  it("resolves bare slugs like Loyverse account keys", () => {
    expect(shopColorKeyForOption("chiang-mai")).toBe("plum");
    expect(shopColorKeyForOption("phangan")).toBe("honey");
  });

  it("returns no pigment for unmatched labels", () => {
    expect(shopColorKeyForOption("Not a shop", "not-a-slug")).toBeNull();
    expect(shopColorKeyForOption("", "")).toBeNull();
  });
});
