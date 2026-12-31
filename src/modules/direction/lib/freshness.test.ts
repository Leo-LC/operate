import { describe, expect, it } from "vitest";
import { isShopUpToDate, lastRealEntryByShop, realEntryAmount } from "./freshness";

/** Ligne write-back Loyverse : ventes/paiements seulement, champs comptables à 0. */
function loyverseRow(location_id: string, entry_date: string, sales: number) {
  return {
    location_id,
    entry_date,
    sales_drinks_ttc: sales,
    exp_staff_meals_cash: 0, exp_fnb_cash: 0, exp_merchandise_cash: 0, exp_animal_care_cash: 0,
    exp_supplies_maintenance_cash: 0, exp_boss_fees_cash: 0, exp_other_cash: 0, exp_makro_bank: 0, exp_other_bank: 0,
    hr_salary_cash: 0, hr_salary_bank: 0, hr_challenge_cash: 0, hr_service_charge_cash: 0, hr_advance_cash: 0,
    cash_deposits: 0, cash_safe: 0,
  };
}

/** Ligne saisie par un humain : dépenses/RH/coffre renseignés. */
function sheetRow(location_id: string, entry_date: string, fields: Partial<Record<string, number>>) {
  return {
    ...loyverseRow(location_id, entry_date, 12_345),
    exp_staff_meals_cash: 100,
    ...fields,
  };
}

const HORIZON = "2026-11-28"; // la veille

describe("realEntryAmount", () => {
  it("renvoie 0 pour une ligne write-back Loyverse sans saisie comptable", () => {
    expect(realEntryAmount(loyverseRow("a", "2026-11-28", 9_000))).toBe(0);
  });

  it("compte les champs comptables présents", () => {
    expect(realEntryAmount(sheetRow("a", "2026-11-28", { cash_deposits: 500 }))).toBeGreaterThan(0);
  });
});

describe("lastRealEntryByShop", () => {
  it("retient la dernière vraie saisie en ignorant les lignes Loyverse plus récentes", () => {
    const result = lastRealEntryByShop(
      [
        sheetRow("a", "2026-11-26", { cash_safe: 12_400 }),
        loyverseRow("a", "2026-11-27", 8_000),
        loyverseRow("a", "2026-11-28", 9_500),
      ],
      HORIZON,
    );
    expect(result.get("a")?.lastRealDate).toBe("2026-11-26");
    expect(result.get("a")?.cashSafe).toBe(12_400);
  });

  it("ignore les provisions saisies à des dates futures (au-delà de l'horizon)", () => {
    const result = lastRealEntryByShop(
      [
        sheetRow("a", "2026-11-20", { cash_safe: 5_000 }),
        sheetRow("a", "2026-12-15", { cash_safe: 99_999 }), // provision future
      ],
      HORIZON,
    );
    expect(result.get("a")?.lastRealDate).toBe("2026-11-20");
    expect(result.get("a")?.cashSafe).toBe(5_000);
  });

  it("renvoie null quand aucune saisie réelle n'existe dans la fenêtre", () => {
    const result = lastRealEntryByShop([loyverseRow("a", "2026-11-28", 3_000)], HORIZON);
    expect(result.get("a")?.lastRealDate ?? null).toBeNull();
    expect(result.get("a")?.cashSafe ?? null).toBeNull();
  });

  it("sépare les boutiques et garde un coffre à 0 légitime", () => {
    const result = lastRealEntryByShop(
      [
        sheetRow("a", "2026-11-28", { cash_safe: 0 }),
        sheetRow("b", "2026-11-25", { cash_safe: 7_000 }),
      ],
      HORIZON,
    );
    expect(result.get("a")?.lastRealDate).toBe("2026-11-28");
    expect(result.get("a")?.cashSafe).toBe(0);
    expect(result.get("b")?.lastRealDate).toBe("2026-11-25");
    expect(result.get("b")?.cashSafe).toBe(7_000);
  });

  it("retient l'horodatage le plus récent parmi les vraies saisies (pas les lignes Loyverse)", () => {
    const rowA = sheetRow("a", "2026-11-28", { cash_safe: 1_000 });
    const rowB = sheetRow("a", "2026-11-20", { cash_safe: 900 });
    const loyverse = loyverseRow("a", "2026-11-28", 5_000);
    (rowA as { updated_at?: string }).updated_at = "2026-11-29T02:41:00Z";
    (rowB as { updated_at?: string }).updated_at = "2026-11-21T04:10:00Z";
    (loyverse as { updated_at?: string }).updated_at = "2026-11-29T16:35:00Z"; // sync nocturne, sans saisie
    const result = lastRealEntryByShop([rowA, rowB, loyverse], HORIZON);
    expect(result.get("a")?.lastUpdatedAt).toBe("2026-11-29T02:41:00Z");
  });
});

describe("isShopUpToDate", () => {
  it("est à jour si la dernière saisie est la veille", () => {
    expect(isShopUpToDate("2026-11-28", HORIZON)).toBe(true);
  });

  it("est obsolète si la dernière saisie est plus ancienne ou absente", () => {
    expect(isShopUpToDate("2026-11-12", HORIZON)).toBe(false);
    expect(isShopUpToDate(null, HORIZON)).toBe(false);
  });
});
