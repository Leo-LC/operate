/**
 * Dépôts aux boss & associés — onglet Coffre de Direction.
 *
 * DEPOSIT_PEOPLE / DEPOSIT_BANKS alimentent la saisie et la validation serveur.
 * SHOP_PEOPLE : mapping boutique (nom court, sans « Capybara Coffee ») →
 * personnes autorisées, pour filtrer la saisie et éviter les coquilles quand un
 * shop ne concerne que certains associés. Une boutique absente de la map
 * propose toutes les personnes.
 */
export interface DepositPerson {
  name: string;
  role: "boss" | "associé";
}

export const DEPOSIT_PEOPLE: DepositPerson[] = [
  { name: "Chris", role: "boss" },
  { name: "Lyes", role: "boss" },
  { name: "Vincent", role: "associé" },
  { name: "Guy", role: "associé" },
  { name: "Greg", role: "associé" },
];

export const DEPOSIT_BANKS = ["Bangkok", "Siam", "Krungsri"] as const;

export type DepositBank = (typeof DEPOSIT_BANKS)[number];

/** Shop (nom court) → personnes autorisées. À compléter par l'owner. */
export const SHOP_PEOPLE: Record<string, string[]> = {
  // Ex. : "Samui": ["Chris", "Lyes"],
};

export function shortShopKey(name: string): string {
  return name.replace(/^Capybara Coffee\s*/i, "").trim() || name;
}

/** Personnes proposées pour un shop (mapping du shop, sinon tout le monde). */
export function peopleForShop(locationName: string): DepositPerson[] {
  const allowed = SHOP_PEOPLE[shortShopKey(locationName)];
  if (!allowed) return DEPOSIT_PEOPLE;
  const allowedSet = new Set(allowed);
  return DEPOSIT_PEOPLE.filter((p) => allowedSet.has(p.name));
}
