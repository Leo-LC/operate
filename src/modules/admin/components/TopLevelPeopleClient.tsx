"use client";

import { useCallback, useEffect, useState } from "react";
import { CopyIcon, Loader2Icon, PlusIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Modal } from "@/components/ui/modal";
import type { AdminLocation } from "@/modules/admin/types";
import { THAI_BANKS } from "@/modules/admin/components/EmployeeForm";
import {
  formatThaiBankAccount,
  getBankAccountPlaceholder,
  normalizeThaiBankAccountDigits,
} from "@/modules/admin/lib/thai-bank-account";
import { EmployeeDocumentsSection } from "@/modules/admin/components/EmployeeDocumentsSection";

/**
 * Onglet « Associés » du module Team : les boss et les associés.
 * Comme les employés, ils sont liés à des shops ; sans la partie Compensation,
 * avec plusieurs comptes en banque (numéro formaté selon la banque, titulaire)
 * et une section documents (passeport…).
 * Source de vérité de la saisie des dépôts (Direction › Coffre).
 */

interface BankAccount {
  id?: string;
  bank: string;
  label: string | null;
  accountNumber: string | null;
  holderName: string | null;
}

interface TopLevelPerson {
  id: string;
  name: string;
  role: string;
  active: boolean;
  shops: Array<{ locationId: string; locationName: string }>;
  bankAccounts: BankAccount[];
  documentsCount: number;
}

interface DraftPerson {
  name: string;
  shopIds: Set<string>;
  banks: BankAccount[];
}

const INPUT_CLASS =
  "w-full rounded-[var(--r-sm)] border border-[var(--line-strong)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--fg)] outline-none transition-colors focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent)] disabled:opacity-60";

function FieldLabel({ children }: { children: React.ReactNode }) {
  return <span className="text-[10px] font-medium uppercase tracking-wide text-[var(--fg-4)]">{children}</span>;
}

function emptyDraft(): DraftPerson {
  return { name: "", shopIds: new Set(), banks: [] };
}

function shortName(name: string): string {
  return name.replace(/^Capybara Coffee\s*/i, "").trim() || name;
}

export function TopLevelPeopleClient({ locations }: { locations: AdminLocation[] }) {
  const [people, setPeople] = useState<TopLevelPerson[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<DraftPerson>(emptyDraft());
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  // Docs de la personne en cours d'édition (rechargés après upload/suppression).
  const [editingDocs, setEditingDocs] = useState<Array<Record<string, unknown>>>([]);
  const [docsBase, setDocsBase] = useState<string | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/top-level-people", { cache: "no-store", signal });
      if (!res.ok) throw new Error(res.status === 403 ? "Accès refusé." : "Chargement impossible.");
      const payload = (await res.json()) as { people: TopLevelPerson[] };
      setPeople(payload.people);
    } catch (loadError) {
      if ((loadError as Error).name !== "AbortError") {
        setError(loadError instanceof Error ? loadError.message : "Chargement impossible.");
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  function openCreate() {
    setEditingId(null);
    setDraft(emptyDraft());
    setFormError(null);
    setDocsBase(null);
    setEditingDocs([]);
    setModalOpen(true);
  }

  function openEdit(person: TopLevelPerson) {
    setEditingId(person.id);
    setDraft({
      name: person.name,
      shopIds: new Set(person.shops.map((s) => s.locationId)),
      banks: person.bankAccounts.map((b) => ({ ...b })),
    });
    setFormError(null);
    const base = `/api/admin/top-level-people/${person.id}/documents`;
    setDocsBase(base);
    setEditingDocs([]);
    setModalOpen(true);
    // Charge les documents (la route renvoie un tableau brut).
    void (async () => {
      try {
        const res = await fetch(base, { cache: "no-store" });
        if (res.ok) {
          const payload = (await res.json()) as Array<Record<string, unknown>>;
          setEditingDocs(Array.isArray(payload) ? payload : []);
        }
      } catch {}
    })();
  }

  function setDraftPatch(patch: Partial<DraftPerson>) {
    setDraft((d) => ({ ...d, ...patch }));
    setFormError(null);
  }

  function toggleShop(locationId: string) {
    setDraft((d) => {
      const shopIds = new Set(d.shopIds);
      if (shopIds.has(locationId)) shopIds.delete(locationId);
      else shopIds.add(locationId);
      return { ...d, shopIds };
    });
  }

  /** Vider les liens = « Tous les shops » (une personne sans lien est proposée partout). */
  function setAllShops() {
    setDraft((d) => ({ ...d, shopIds: new Set() }));
  }

  const allShops = draft.shopIds.size === 0;

  function addBank() {
    setDraft((d) => ({ ...d, banks: [...d.banks, { bank: "", label: null, accountNumber: null, holderName: null }] }));
  }

  function updateBank(index: number, patch: Partial<BankAccount>) {
    setDraft((d) => {
      const banks = [...d.banks];
      banks[index] = { ...banks[index], ...patch };
      return { ...d, banks };
    });
  }

  /** Numéro reformatté selon la banque choisie (mêmes tirets que chez les employés). */
  function setAccountNumber(index: number, value: string, bankName: string) {
    updateBank(index, { accountNumber: formatThaiBankAccount(value, bankName) });
  }

  /** Changement de banque : le numéro existant est reformatté pour la nouvelle banque. */
  function setBankName(index: number, bankName: string) {
    setDraft((d) => {
      const banks = [...d.banks];
      const current = banks[index];
      banks[index] = {
        ...current,
        bank: bankName,
        accountNumber: current.accountNumber ? formatThaiBankAccount(current.accountNumber, bankName) : current.accountNumber,
      };
      return { ...d, banks };
    });
  }

  function removeBank(index: number) {
    setDraft((d) => ({ ...d, banks: d.banks.filter((_, i) => i !== index) }));
  }

  async function save() {
    if (!draft.name.trim()) {
      setFormError("Le nom est obligatoire.");
      return;
    }
    setSaving(true);
    setFormError(null);
    const payload = {
      name: draft.name.trim(),
      shops: Array.from(draft.shopIds),
      bankAccounts: draft.banks.map((b) => ({
        bank: b.bank,
        label: b.label,
        account_number: b.accountNumber,
        holder_name: b.holderName,
      })),
    };
    try {
      const res = await fetch(editingId ? `/api/admin/top-level-people/${editingId}` : "/api/admin/top-level-people", {
        method: editingId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(err?.error ?? "Enregistrement impossible.");
      }
      toast.success(editingId ? "Personne mise à jour" : "Personne ajoutée");
      setModalOpen(false);
      void load();
    } catch (saveError) {
      setFormError(saveError instanceof Error ? saveError.message : "Enregistrement impossible.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="dir-stack">
      <div className="flex items-center justify-end">
        <Button onClick={openCreate}>
          <PlusIcon />
          Ajouter une personne
        </Button>
      </div>

      {loading && !people ? (
        <div className="flex flex-col gap-4" aria-label="Chargement">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-28 animate-pulse rounded-[var(--r-lg)] border border-[var(--line)] bg-[var(--surface-2)]" />
          ))}
        </div>
      ) : error ? (
        <Card className="gap-3 border-[var(--bad)] bg-[var(--bad-soft)]">
          <CardTitle>Chargement impossible</CardTitle>
          <CardDescription className="text-[var(--bad)]">{error}</CardDescription>
          <Button variant="secondary" className="w-fit" onClick={() => void load()}>Réessayer</Button>
        </Card>
      ) : (
        <div className="flex flex-col gap-4">
          {(people ?? []).map((person) => (
            <div
              key={person.id}
              role="button"
              tabIndex={0}
              className="dir-panel cursor-pointer text-left outline-none transition-colors hover:border-[var(--line-strong)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
              onClick={() => openEdit(person)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  openEdit(person);
                }
              }}
            >
              <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-3">
                <div className="min-w-0">
                  <h3 className="text-[15px] font-semibold text-[var(--fg)]">{person.name}</h3>
                  <p className="mt-1 text-[13px] text-[var(--fg-3)]">
                    {person.shops.length === 0 ? "Tous les shops" : person.shops.map((s) => shortName(s.locationName)).join(" · ")}
                  </p>
                </div>
                <span className="shrink-0 text-[11px] text-[var(--fg-4)]">
                  {person.documentsCount > 0 ? `${person.documentsCount} document${person.documentsCount > 1 ? "s" : ""}` : "Aucun document"}
                </span>
              </div>

              {person.bankAccounts.length > 0 && (
                <div className="flex flex-col gap-2 border-t border-[var(--line-2)] pt-3">
                  {person.bankAccounts.map((account, index) => {
                    const formatted = account.accountNumber ? formatThaiBankAccount(account.accountNumber, account.bank) : "";
                    return (
                      <div key={account.id ?? index} className="flex items-center justify-between gap-4 rounded-[var(--r-sm)] bg-[var(--surface-2)] px-3.5 py-2.5">
                        <div className="min-w-0">
                          <p className="text-[13px] font-medium text-[var(--fg)]">{account.bank}</p>
                          <p className="mt-0.5 font-mono text-[12px] tabular-nums text-[var(--fg-3)]">
                            {[formatted, account.holderName].filter(Boolean).join(" · ") || "—"}
                          </p>
                        </div>
                        <button
                          type="button"
                          className="shrink-0 cursor-pointer rounded-[var(--r-sm)] p-1.5 text-[var(--fg-4)] transition-colors hover:bg-[var(--surface)] hover:text-[var(--fg)]"
                          aria-label={`Copier les détails bancaires de ${account.bank}`}
                          title="Copier les détails bancaires"
                          onClick={(e) => {
                            e.stopPropagation();
                            void navigator.clipboard.writeText(
                              [account.bank, normalizeThaiBankAccountDigits(account.accountNumber, account.bank), account.holderName]
                                .filter(Boolean)
                                .join("\n"),
                            );
                            toast.success("Détails bancaires copiés");
                          }}
                        >
                          <CopyIcon className="size-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
          {(people ?? []).length === 0 && <div className="dir-empty">Aucune personne pour le moment.</div>}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingId ? "Modifier la personne" : "Ajouter une personne"}
        width={560}
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)} disabled={saving}>Annuler</Button>
            <Button onClick={() => void save()} disabled={saving}>
              {saving ? <Loader2Icon className="animate-spin" /> : null}
              {editingId ? "Enregistrer" : "Ajouter"}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-5">
          <label className="flex flex-col gap-1.5">
            <FieldLabel>Nom</FieldLabel>
            <input className={INPUT_CLASS} type="text" value={draft.name} onChange={(e) => setDraftPatch({ name: e.target.value })} disabled={saving} />
          </label>

          <div className="flex flex-col gap-1.5">
            <FieldLabel>Shops</FieldLabel>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={setAllShops}
                aria-pressed={allShops}
                className={`inline-flex h-7 cursor-pointer items-center rounded-[var(--r-pill)] border px-3 text-[12px] transition-colors ${
                  allShops
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] font-semibold text-[var(--accent-text)]"
                    : "border-[var(--line-strong)] bg-[var(--surface)] text-[var(--fg-3)] hover:text-[var(--fg)]"
                }`}
              >
                Tous les shops
              </button>
              {locations.map((loc) => {
                const active = draft.shopIds.has(loc.id);
                return (
                  <button
                    key={loc.id}
                    type="button"
                    onClick={() => toggleShop(loc.id)}
                    aria-pressed={active}
                    className={`inline-flex h-7 cursor-pointer items-center rounded-[var(--r-pill)] border px-3 text-[12px] transition-colors ${
                      active
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] font-semibold text-[var(--accent-text)]"
                        : "border-[var(--line-strong)] bg-[var(--surface)] text-[var(--fg-3)] hover:text-[var(--fg)]"
                    }`}
                  >
                    {shortName(loc.name)}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <FieldLabel>Comptes en banque</FieldLabel>
              <Button variant="ghost" size="sm" onClick={addBank}>
                <PlusIcon />
                Ajouter un compte
              </Button>
            </div>
            {draft.banks.length === 0 && <p className="text-[12px] text-[var(--fg-4)]">Aucun compte.</p>}
            {draft.banks.map((bank, index) => (
              <div key={index} className="flex flex-col gap-2 rounded-[var(--r-sm)] bg-[var(--surface-2)] p-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-[var(--fg-3)]">Compte {index + 1}</span>
                  <button type="button" onClick={() => removeBank(index)} className="text-[var(--fg-4)] hover:text-[var(--bad)]" aria-label="Supprimer ce compte">
                    <Trash2Icon className="size-3.5" />
                  </button>
                </div>
                <select className={INPUT_CLASS} value={bank.bank} onChange={(e) => setBankName(index, e.target.value)} disabled={saving}>
                  <option value="">Banque…</option>
                  {THAI_BANKS.filter(Boolean).map((b) => (
                    <option key={b} value={b}>{b}</option>
                  ))}
                </select>
                <input
                  className={INPUT_CLASS}
                  type="text"
                  inputMode="numeric"
                  placeholder={getBankAccountPlaceholder(bank.bank)}
                  value={bank.accountNumber ?? ""}
                  onChange={(e) => setAccountNumber(index, e.target.value, bank.bank)}
                  disabled={saving}
                />
                <input
                  className={INPUT_CLASS}
                  type="text"
                  placeholder="Titulaire du compte"
                  value={bank.holderName ?? ""}
                  onChange={(e) => updateBank(index, { holderName: e.target.value })}
                  disabled={saving}
                />
                <input
                  className={INPUT_CLASS}
                  type="text"
                  placeholder="Libellé (optionnel, ex. Compte principal)"
                  value={bank.label ?? ""}
                  onChange={(e) => updateBank(index, { label: e.target.value })}
                  disabled={saving}
                />
              </div>
            ))}
          </div>

          {formError && <p className="text-[12px] text-[var(--bad)]">{formError}</p>}

          {editingId && docsBase && (
            <div className="border-t border-[var(--line)] pt-4">
              <EmployeeDocumentsSection
                employeeId={editingId}
                apiBase={docsBase}
                documents={editingDocs as never}
                onRefresh={() => {
                  void (async () => {
                    try {
                      const res = await fetch(docsBase, { cache: "no-store" });
                      if (res.ok) {
                        const payload = (await res.json()) as Array<Record<string, unknown>>;
                        setEditingDocs(Array.isArray(payload) ? payload : []);
                      }
                    } catch {}
                    void load();
                  })();
                }}
              />
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
