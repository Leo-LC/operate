"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2Icon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Modal } from "@/components/ui/modal";
import { ShopSingleSelect } from "@/components/ui/filters";
import type { AdminLocation } from "@/modules/admin/types";
import { THAI_BANKS } from "@/modules/admin/components/EmployeeForm";
import { formatThaiBankAccount } from "@/modules/admin/lib/thai-bank-account";
import { EmployeeDocumentsSection } from "@/modules/admin/components/EmployeeDocumentsSection";

/**
 * Onglet « Associés » du module Employees : les boss et les associés.
 * Comme les employés, ils sont liés à des shops ; sans la partie Compensation,
 * avec plusieurs comptes en banque et une section documents (passeport…).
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

  const [shopFilter, setShopFilter] = useState<string | null>(null);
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

  const visiblePeople = useMemo(() => {
    const list = people ?? [];
    return shopFilter ? list.filter((p) => p.shops.some((s) => s.locationId === shopFilter)) : list;
  }, [people, shopFilter]);

  return (
    <div className="dir-stack">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ShopSingleSelect options={locations} value={shopFilter ?? ""} onChange={(id) => setShopFilter(id === "" ? null : id)} allowAll compactMobile allLabel="Tous les shops" />
        <Button onClick={openCreate}>
          <PlusIcon />
          Ajouter une personne
        </Button>
      </div>

      {loading && !people ? (
        <div className="flex flex-col gap-3" aria-label="Chargement">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-20 animate-pulse rounded-[var(--r-lg)] border border-[var(--line)] bg-[var(--surface-2)]" />
          ))}
        </div>
      ) : error ? (
        <Card className="gap-3 border-[var(--bad)] bg-[var(--bad-soft)]">
          <CardTitle>Chargement impossible</CardTitle>
          <CardDescription className="text-[var(--bad)]">{error}</CardDescription>
          <Button variant="secondary" className="w-fit" onClick={() => void load()}>Réessayer</Button>
        </Card>
      ) : (
        <div className="flex flex-col gap-3">
          {visiblePeople.map((person) => (
            <button
              key={person.id}
              type="button"
              className="dir-panel cursor-pointer text-left outline-none transition-colors hover:border-[var(--line-strong)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
              style={{ gap: 10 }}
              onClick={() => openEdit(person)}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2">
                  <h3 className="truncate text-[15px] font-semibold text-[var(--fg)]">{person.name}</h3>
                  <PencilIcon className="size-3.5 shrink-0 text-[var(--fg-4)]" />
                </div>
                <span className="text-[11px] text-[var(--fg-4)]">
                  {person.documentsCount > 0 ? `${person.documentsCount} document${person.documentsCount > 1 ? "s" : ""}` : "Aucun document"}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                <div className="min-w-0">
                  <FieldLabel>Shops</FieldLabel>
                  <p className="text-[12px] text-[var(--fg-2)]">
                    {person.shops.length === 0 ? "—" : person.shops.map((s) => shortName(s.locationName)).join(" · ")}
                  </p>
                </div>
                <div className="min-w-0 flex-1">
                  <FieldLabel>Comptes en banque</FieldLabel>
                  {person.bankAccounts.length === 0 ? (
                    <p className="text-[12px] text-[var(--fg-2)]">—</p>
                  ) : (
                    person.bankAccounts.map((b, i) => (
                      <p key={b.id ?? i} className="text-[12px] tabular-nums text-[var(--fg-2)]">
                        <span className="font-mono">{b.bank}{b.accountNumber ? ` · ${formatThaiBankAccount(b.accountNumber)}` : ""}</span>
                        {b.holderName ? <span className="text-[var(--fg-4)]"> — {b.holderName}</span> : null}
                      </p>
                    ))
                  )}
                </div>
              </div>
            </button>
          ))}
          {visiblePeople.length === 0 && (
            <div className="dir-empty">Aucune personne{shopFilter ? " sur ce shop" : ""}.</div>
          )}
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
        <div className="flex flex-col gap-4">
          <label className="flex flex-col gap-1.5">
            <FieldLabel>Nom</FieldLabel>
            <input className={INPUT_CLASS} type="text" value={draft.name} onChange={(e) => setDraftPatch({ name: e.target.value })} disabled={saving} />
          </label>

          <div className="flex flex-col gap-1.5">
            <FieldLabel>Shops</FieldLabel>
            <div className="flex flex-wrap gap-1.5">
              {locations.map((loc) => {
                const active = draft.shopIds.has(loc.id);
                return (
                  <button
                    key={loc.id}
                    type="button"
                    onClick={() => toggleShop(loc.id)}
                    aria-pressed={active}
                    className={`inline-flex h-7 cursor-pointer items-center rounded-[var(--r-pill)] border px-2.5 text-[12px] transition-colors ${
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

          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <FieldLabel>Comptes en banque</FieldLabel>
              <Button variant="ghost" size="sm" onClick={addBank}>
                <PlusIcon />
                Ajouter un compte
              </Button>
            </div>
            {draft.banks.length === 0 && <p className="text-[11px] text-[var(--fg-4)]">Aucun compte.</p>}
            {draft.banks.map((bank, index) => (
              <div key={index} className="flex flex-col gap-1.5 rounded-[var(--r-sm)] bg-[var(--surface-2)] p-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-[var(--fg-3)]">Compte {index + 1}</span>
                  <button type="button" onClick={() => removeBank(index)} className="text-[var(--fg-4)] hover:text-[var(--bad)]" aria-label="Supprimer ce compte">
                    <Trash2Icon className="size-3.5" />
                  </button>
                </div>
                <select className={INPUT_CLASS} value={bank.bank} onChange={(e) => updateBank(index, { bank: e.target.value })} disabled={saving}>
                  <option value="">Banque…</option>
                  {THAI_BANKS.filter(Boolean).map((b) => (
                    <option key={b} value={b}>{b}</option>
                  ))}
                </select>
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
                  placeholder="Numéro de compte (optionnel)"
                  value={bank.accountNumber ?? ""}
                  onChange={(e) => updateBank(index, { accountNumber: e.target.value })}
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
            <div className="border-t border-[var(--line)] pt-3">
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
