/** Helpers partagés des routes top-level people (module Employees › Top level). */

interface BankAccountPayload {
  bank?: unknown;
  label?: unknown;
  account_number?: unknown;
  holder_name?: unknown;
}

/** Valide et normalise les comptes en banque d'un payload (au moins une banque par compte). */
export function sanitizeBankAccounts(
  input: unknown,
): { ok: true; value: Array<{ bank: string; label: string | null; account_number: string | null; holder_name: string | null }> } | { ok: false; error: string } {
  if (!Array.isArray(input)) return { ok: false, error: "Comptes en banque invalides" };
  const out: Array<{ bank: string; label: string | null; account_number: string | null; holder_name: string | null }> = [];
  for (const raw of input as BankAccountPayload[]) {
    const bank = typeof raw.bank === "string" ? raw.bank.trim() : "";
    if (!bank || bank.length > 60) return { ok: false, error: "Banque invalide" };
    const holderName = typeof raw.holder_name === "string" && raw.holder_name.trim() ? raw.holder_name.trim().slice(0, 80) : null;
    const label = typeof raw.label === "string" && raw.label.trim() ? raw.label.trim().slice(0, 80) : null;
    const accountNumber =
      typeof raw.account_number === "string" && raw.account_number.trim() ? raw.account_number.trim().slice(0, 40) : null;
    out.push({ bank, label, account_number: accountNumber, holder_name: holderName });
  }
  return { ok: true, value: out };
}
