/**
 * Dépôts aux boss & associés — onglet Coffre de Direction.
 *
 * Les personnes et leurs comptes en banque vivent en DB (top_level_people,
 * gérées dans le module Employees › Top level) : la saisie des dépôts
 * pré-remplit les champs à partir de ces données.
 * DEPOSIT_BANKS ne sert que de repli quand une personne n'a aucun compte
 * enregistré — mêmes libellés que THAI_BANKS (EmployeeForm) pour la cohérence.
 */
export const DEPOSIT_BANKS = [
  "Bangkok Bank",
  "Siam Commercial Bank (SCB)",
  "Kasikorn Bank (KBank)",
  "Krungthai Bank",
  "Bank of Ayudhya (Krungsri)",
  "Krungsri",
  "TMBThanachart Bank (TTB)",
] as const;

export type DepositBank = (typeof DEPOSIT_BANKS)[number];

/**
 * Versements en espèces : pour les personnes sans compte en banque.
 * Stocké tel quel dans `boss_deposits.bank` (texte libre) — même valeur
 * à l'affichage dans les cards de détail.
 */
export const DEPOSIT_CASH_BANK = "Cash";
