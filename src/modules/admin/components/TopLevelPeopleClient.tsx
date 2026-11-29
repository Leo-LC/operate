"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2Icon, PlusIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Drawer } from "@/components/ui/drawer";
import { Pill } from "@/components/ui/pill";
import type { AdminLocation } from "@/modules/admin/types";
import { THAI_BANKS } from "@/modules/admin/components/EmployeeForm";
import { formatThaiBankAccount } from "@/modules/admin/lib/thai-bank-account";
import { EmployeeDocumentsSection } from "@/modules/admin/components/EmployeeDocumentsSection";

/**
 * Onglet « Top level » du module Employees : les boss et les associés.
 * Comme les employés, ils sont liés à des shops ; sans la partie Compensation,
 * avec plusieurs comptes en banque et une section documents (passeport…).
 * Source de vérité de la saisie des dépôts (Direction › Coffre).
 */

interface BankAccount {
  id?: string;
  bank: string;
  label: string | null;
  accountNumber: string | null;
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
  role: "boss" | "associé";
  shopIds: Set<string>;
  banks: BankAccount[];
}

const ROLE_LABEL: Record<string, string> = { boss: "Boss", "associé": "Associé" };
const ROLE_TONE: Record<string, "bronze" | "neutral"> = { boss: "bronze", "associé": "neutral" };

const INPUT_CLASS =
  "w-full rounded-[var(--r-sm)] border border-[var(--line-strong)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--fg)] outline-none transition-colors focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent)] disabled:opacity-60";

function FieldLabel({ children }: { children: React.ReactNode }) {
  return <span className="text-[10px] font-medium uppercase tracking-wide text-[var(--fg-4)]">{children}</span>;
}

function emptyDraft(): DraftPerson {
  return { name: "", role: "associé", shopIds: new Set(), banks: [] };
}

export function TopLevelPeopleClient({ locations }: { locations: AdminLocation[] }) {
  const [people, setPeople] = useState<TopLevelPerson[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [drawerOpen, setDrawerOpen] = useState(false);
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
    setDrawerOpen(true);
  }

  function openEdit(person: TopLevelPerson) {
    setEditingId(person.id);
    setDraft({
      name: person.name,
      role: person.role === "boss" ? "boss" : "associé",
      shopIds: new Set(person.shops.map((s) => s.locationId)),
      banks: person.bankAccounts.map((b) => ({ ...b })),
    });
    setFormError(null);
    const base = `/api/admin/top-level-people/${person.id}/documents`;
    setDocsBase(base);
    setEditingDocs([]);
    setDrawerOpen(true);
    // Charge les documents pour l'édition (la route renvoie un tableau brut).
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
    setDraft((d) => ({ ...d, banks: [...d.banks, { bank: "", label: null, accountNumber: null }] }));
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
      role: draft.role,
      shops: Array.from(draft.shopIds),
      bankAccounts: draft.banks.map((b) => ({ bank: b.bank, label: b.label, account_number: b.accountNumber })),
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
      setDrawerOpen(false);
      void load();
    } catch (saveError) {
      setFormError(saveError instanceof Error ? saveError.message : "Enregistrement impossible.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="dir-stack">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="dir-panel-title">Boss &amp; associés</h3>
          <p className="mt-0.5 text-[11px] text-[var(--fg-4)]">
            Personnes du top level — liées aux shops, comptes en banque et documents. Alimente la saisie des dépôts.
          </p>
        </div>
        <Button onClick={openCreate}>
          <PlusIcon />
          Ajouter une personne
        </Button>
      </div>

      {loading && !people ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-label="Chargement">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-40 animate-pulse rounded-[var(--r-lg)] border border-[var(--line)] bg-[var(--surface-2)]" />
          ))}
        </div>
      ) : error ? (
        <Card className="gap-3 border-[var(--bad)] bg-[var(--bad-soft)]">
          <CardTitle>Chargement impossible</CardTitle>
          <CardDescription className="text-[var(--bad)]">{error}</CardDescription>
          <Button variant="secondary" className="w-fit" onClick={() => void load()}>Réessayer</Button>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {(people ?? []).map((person) => (
            <button
              key={person.id}
              type="button"
              className="dir-panel cursor-pointer text-left outline-none transition-colors hover:border-[var(--line-strong)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
              style={{ gap: 8 }}
              onClick={() => openEdit(person)}
            >
              <div className="flex items-center justify-between gap-3">
                <h3 className="truncate text-[13px] font-semibold text-[var(--fg)]">{person.name}</h3>
                <Pill tone={ROLE_TONE[person.role] ?? "neutral"} size="sm">{ROLE_LABEL[person.role] ?? person.role}</Pill>
              </div>
              <p className="text-[11px] text-[var(--fg-4)]">
                {person.shops.length === 0
                  ? "Aucun shop lié"
                  : person.shops.map((s) => s.locationName.replace(/^Capybara Coffee\s*/i, "").trim() || s.locationName).join(" · ")}
              </p>
              <div className="flex flex-col gap-1">
                {person.bankAccounts.length === 0 ? (
                  <p className="text-[11px] text-[var(--fg-4)]">Aucun compte en banque</p>
                ) : (
                  person.bankAccounts.map((b, i) => (
                    <p key={b.id ?? i} className="font-mono text-[11px] tabular-nums text-[var(--fg-2)]">
                      {b.bank}
                      {b.accountNumber ? ` · ${formatThaiBankAccount(b.accountNumber)}` : ""}
                      {b.label ? ` (${b.label})` : ""}
                    </p>
                  ))
                )}
              </div>
              <p className="text-[11px] text-[var(--fg-4)]">
                {person.documentsCount > 0 ? `${person.documentsCount} document${person.documentsCount > 1 ? "s" : ""}` : "Aucun document"}
              </p>
            </button>
          ))}
        </div>
      )}

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={editingId ? "Modifier la personne" : "Ajouter une personne"}
        description="Boss ou associé — lié aux shops, avec ses comptes en banque et ses documents."
        width={480}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDrawerOpen(false)} disabled={saving}>Annuler</Button>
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
          <label className="flex flex-col gap-1.5">
            <FieldLabel>Rôle</FieldLabel>
            <select className={INPUT_CLASS} value={draft.role} onChange={(e) => setDraftPatch({ role: e.target.value as "boss" | "associé" })} disabled={saving}>
              <option value="boss">Boss</option>
              <option value="associé">Associé</option>
            </select>
          </label>

          <div className="flex flex-col gap-1.5">
            <FieldLabel>Shops</FieldLabel>
            <div className="flex flex-wrap gap-1.5">
              {locations.map((loc) => {
                const active = draft.shopIds.has(loc.id);
                const short = loc.name.replace(/^Capybara Coffee\s*/i, "").trim() || loc.name;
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
                    {short}
                  </button>
                );
              })}
            </div>
            <span className="text-[11px] text-[var(--fg-4)]">Sans shop lié, la personne est proposée partout à la saisie des dépôts.</span>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <FieldLabel>Comptes en banque</FieldLabel>
              <Button variant="ghost" size="sm" onClick={addBank}>
                <PlusIcon />
                Ajouter un compte
              </Button>
            </div>
            {draft.banks.length === 0 && (
              <p className="text-[11px] text-[var(--fg-4)]">Aucun compte — la saisie des dépôts proposera les banques usuelles.</p>
            )}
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
              <FieldLabel>Documents (passeport, contrat…)</FieldLabel>
              <div className="mt-2">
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
            </div>
          )}
        </div>
      </Drawer>
    </div>
  );
}
