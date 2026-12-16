"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDownIcon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Drawer } from "@/components/ui/drawer";
import { DateRangePicker, ShopSingleSelect, bangkokToday, monthStartToday } from "@/components/ui/filters";
import { DEPOSIT_BANKS, DEPOSIT_CASH_BANK } from "@/modules/direction/config";
import { formatThaiBankAccount } from "@/modules/admin/lib/thai-bank-account";

// ── Helpers ──────────────────────────────────────────────────────────────
function fmtN(n: number) {
  return n.toLocaleString("en-US", { maximumFractionDigits: 0 });
}
function fmtMoney(n: number) {
  return `${n < 0 ? "−" : ""}฿${fmtN(Math.abs(n))}`;
}
function dateLabel(value: string, withYear = true) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "long",
    ...(withYear ? { year: "numeric" } : {}),
  });
}
function dayLabel(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
}
function shortShopName(name: string): string {
  return name.replace(/^Capybara Coffee\s*/i, "").trim() || name;
}

// ── Types mirroring /api/direction/deposits ───────────────────────────
interface Deposit {
  id: string;
  entryDate: string;
  locationId: string;
  locationName: string;
  personId: string | null;
  person: string;
  bank: string;
  amount: number;
  comment: string | null;
}
interface PersonOption {
  id: string;
  name: string;
  role: string;
  shops: string[];
  bankAccounts: Array<{ bank: string; label: string | null; accountNumber: string | null }>;
}
interface DepositsData {
  period: { from: string; to: string };
  locations: { id: string; name: string }[];
  people: PersonOption[];
  deposits: Deposit[];
}

interface PersonCard {
  name: string;
  role: string | null;
  deposits: Deposit[];
  total: number;
}

function LoadingView() {
  return (
    <div className="dir-stack" aria-label="Chargement des dépôts">
      {Array.from({ length: 3 }).map((_, i) => (
        <div key={i} className="h-36 animate-pulse rounded-(--r-lg) border border-(--line) bg-(--surface-2)" />
      ))}
    </div>
  );
}

// Cache module clé par période : le composant est démonté à chaque changement
// d'onglet — re-entrer affiche immédiatement les données déjà chargées pour la
// période, revalidation en arrière-plan.
let depositsCache: { key: string; data: DepositsData } | null = null;

// ── Saisie en tableau (owner) ────────────────────────────────────────
interface GridRow {
  key: number;
  /** Dépôt existant (mode modification) : PATCH à l'enregistrement. */
  id?: string;
  date: string;
  locationId: string;
  personId: string;
  amount: string;
  bank: string;
  comment: string;
}

const GRID_INPUT =
  "w-full rounded-(--r-sm) border border-transparent bg-(--surface-2) px-2 py-1.5 text-[12px] text-(--fg) outline-none transition-colors focus:border-(--accent) focus:bg-(--surface) focus:ring-1 focus:ring-(--accent)";

function invalidClass(invalid: boolean) {
  return invalid ? "border-(--bad) bg-(--bad-soft)" : "";
}

function DepositGridDrawer({
  open,
  onClose,
  data,
  onSaved,
  editing = null,
}: {
  open: boolean;
  onClose: () => void;
  data: DepositsData | null;
  onSaved: () => void;
  /** Dépôt en modification : le drawer se pré-remplit et enregistre via PATCH. */
  editing?: Deposit | null;
}) {
  const [rows, setRows] = useState<GridRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [gridError, setGridError] = useState<string | null>(null);
  const nextKey = useRef(1);

  // Une ligne neuve au début d'une session de saisie, pré-remplie à la date du jour.
  // En modification : TOUS les dépôts du jour du dépôt cliqué — corriger un
  // jour entier d'un coup plutôt qu'une ligne isolée dans un grand tableau.
  useEffect(() => {
    if (!open) return;
    if (editing) {
      const sameDay = (data?.deposits ?? [])
        .filter((d) => d.entryDate === editing.entryDate)
        .map((d) => ({
          key: nextKey.current++,
          id: d.id,
          date: d.entryDate,
          locationId: d.locationId,
          personId: d.personId ?? "",
          amount: String(d.amount),
          bank: d.bank,
          comment: d.comment ?? "",
        }));
      setRows(sameDay.length > 0 ? sameDay : [{
        key: nextKey.current++,
        id: editing.id,
        date: editing.entryDate,
        locationId: editing.locationId,
        personId: editing.personId ?? "",
        amount: String(editing.amount),
        bank: editing.bank,
        comment: editing.comment ?? "",
      }]);
    } else {
      const today = bangkokToday();
      setRows([{ key: nextKey.current++, date: today, locationId: "", personId: "", amount: "", bank: "", comment: "" }]);
    }
    setGridError(null);
  }, [open, editing, data]);

  const people = data?.people ?? [];
  const locations = data?.locations ?? [];

  const personById = useMemo(() => new Map((data?.people ?? []).map((p) => [p.id, p])), [data]);

  /** Personnes proposées pour un shop : celles qui y sont liées, plus celles
   *  sans aucun lien (« tous les shops ») — union, pas un repli exclusif : un
   *  associé « tous les shops » doit rester proposable même si le shop a
   *  d'autres associés liés explicitement. */
  function peopleForLocation(locationId: string): PersonOption[] {
    return people.filter((p) => p.shops.includes(locationId) || p.shops.length === 0);
  }

  /** Banques proposées : les comptes de la personne, sinon la liste de repli.
   *  « Cash » est toujours disponible (versements en espèces, sans compte). */
  function banksForPerson(personId: string): Array<{ value: string; text: string }> {
    const person = personById.get(personId);
    const accounts = person?.bankAccounts ?? [];
    const seen = new Set<string>();
    const out: Array<{ value: string; text: string }> = [];
    for (const account of accounts) {
      if (seen.has(account.bank)) continue;
      seen.add(account.bank);
      const bits = [account.bank];
      if (account.label) bits.push(account.label);
      if (account.accountNumber) bits.push(formatThaiBankAccount(account.accountNumber));
      out.push({ value: account.bank, text: bits.join(" · ") });
    }
    if (out.length === 0) out.push(...DEPOSIT_BANKS.map((b) => ({ value: b, text: b })));
    out.push({ value: DEPOSIT_CASH_BANK, text: DEPOSIT_CASH_BANK });
    return out;
  }

  function updateRow(key: number, patch: Partial<GridRow>) {
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
    setGridError(null);
  }

  function selectLocation(key: number, locationId: string) {
    setRows((rs) =>
      rs.map((r) => {
        if (r.key !== key) return r;
        // Un shop ne concerne que certaines personnes : liées explicitement,
        // ou « tous les shops » (aucun lien). On vide si la personne actuelle
        // n'est plus proposée (évite les coquilles).
        const allowed = people
          .filter((p) => p.shops.includes(locationId) || p.shops.length === 0)
          .map((p) => p.id);
        const stillAllowed = allowed.includes(r.personId);
        return { ...r, locationId, personId: stillAllowed ? r.personId : "", bank: stillAllowed ? r.bank : "" };
      }),
    );
  }

  function selectPerson(key: number, personId: string) {
    const accounts = personById.get(personId)?.bankAccounts ?? [];
    // Sans compte en banque : on pré-remplit « Cash » plutôt qu'un champ vide.
    const firstBank = accounts.length > 0 ? accounts[0].bank : DEPOSIT_CASH_BANK;
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, personId, bank: firstBank } : r)));
  }

  function addRow() {
    // Entrée en chaîne : la date se recopie de la dernière ligne.
    const lastDate = rows[rows.length - 1]?.date ?? bangkokToday();
    setRows((rs) => [...rs, { key: nextKey.current++, date: lastDate, locationId: "", personId: "", amount: "", bank: "", comment: "" }]);
  }

  function removeRow(key: number) {
    const row = rows.find((r) => r.key === key);
    if (!row) return;
    if (row.id) {
      // Dépôt existant : suppression immédiate (même chemin que la liste),
      // confirmée — le jour reste ouvert pour continuer les corrections.
      if (!window.confirm(`Supprimer le dépôt de ${fmtMoney(Number(row.amount))} (${row.bank}) ?`)) return;
      void (async () => {
        try {
          const res = await fetch(`/api/direction/deposits?id=${encodeURIComponent(row.id!)}`, { method: "DELETE" });
          if (!res.ok) {
            const payload = (await res.json().catch(() => null)) as { error?: string } | null;
            throw new Error(payload?.error ?? "Suppression impossible.");
          }
          toast.success("Dépôt supprimé");
          setRows((rs) => rs.filter((r) => r.key !== key));
          onSaved();
        } catch (deleteError) {
          setGridError(deleteError instanceof Error ? deleteError.message : "Suppression impossible.");
        }
      })();
      return;
    }
    setRows((rs) => (rs.length > 1 ? rs.filter((r) => r.key !== key) : rs));
  }

  const rowInvalid = (row: GridRow) => ({
    date: !row.date,
    locationId: !row.locationId,
    personId: !row.personId,
    amount: !(Number(row.amount) > 0),
    bank: !row.bank,
  });
  const hasInvalid = rows.some((r) => Object.values(rowInvalid(r)).some(Boolean));

  async function saveAll() {
    if (hasInvalid) {
      setGridError("Complète les cellules en rouge (ou supprime les lignes incomplètes).");
      return;
    }
    setSaving(true);
    setGridError(null);
    try {
      // Modification : PATCH chaque dépôt existant du jour, POST en série
      // pour les lignes ajoutées (un dépôt existant garde son historique).
      const existing = rows.filter((r) => r.id);
      const fresh = rows.filter((r) => !r.id);
      const fields = (r: GridRow) => ({
        entryDate: r.date,
        locationId: r.locationId,
        personId: r.personId,
        amount: Number(r.amount),
        bank: r.bank,
        comment: r.comment,
      });
      await Promise.all(
        existing.map((r) =>
          fetch("/api/direction/deposits", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: r.id, ...fields(r) }),
          }).then(async (res) => {
            if (!res.ok) {
              const payload = (await res.json().catch(() => null)) as { error?: string } | null;
              throw new Error(payload?.error ?? "Enregistrement impossible.");
            }
          }),
        ),
      );
      if (fresh.length > 0) {
        const res = await fetch("/api/direction/deposits", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ deposits: fresh.map(fields) }),
        });
        if (!res.ok) {
          const payload = (await res.json().catch(() => null)) as { error?: string } | null;
          throw new Error(payload?.error ?? "Enregistrement impossible.");
        }
      }
      const touched = rows.length;
      toast.success(
        editing
          ? `Dépôts du jour enregistrés (${touched})`
          : `${touched} dépôt${touched > 1 ? "s" : ""} enregistré${touched > 1 ? "s" : ""}`,
      );
      onSaved();
      onClose();
    } catch (saveError) {
      setGridError(saveError instanceof Error ? saveError.message : "Enregistrement impossible.");
    } finally {
      setSaving(false);
    }
  }

  const total = rows.reduce((s, r) => s + (Number(r.amount) > 0 ? Number(r.amount) : 0), 0);

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={editing ? `Dépôts du ${dateLabel(editing.entryDate, false)}` : "Ajouter des dépôts"}
      description={
        editing
          ? "Tous les dépôts du jour — corrige, ajoute ou supprime une ligne, puis enregistre."
          : "Une ligne par virement — Tab pour passer d'une cellule à l'autre, les lignes se remplissent en chaîne."
      }
      width={860}
      footer={
        <>
          <span className="text-[12px] text-(--fg-3)">
            {rows.length} ligne{rows.length > 1 ? "s" : ""} · {fmtMoney(total)}
          </span>
          <div className="ml-auto flex items-center gap-2">
            <Button variant="ghost" onClick={onClose} disabled={saving}>Annuler</Button>
            <Button onClick={() => void saveAll()} disabled={saving}>
              Enregistrer
            </Button>
          </div>
        </>
      }
    >
      <div className="ui-table-scroll">
        <table className="w-full" style={{ minWidth: 760 }}>
          <thead>
            <tr className="border-b border-(--line) text-left text-[10px] font-medium uppercase tracking-wide text-(--fg-4)">
              <th className="px-1.5 py-2 font-medium" style={{ width: 128 }}>Date</th>
              <th className="px-1.5 py-2 font-medium" style={{ width: 150 }}>Shop</th>
              <th className="px-1.5 py-2 font-medium" style={{ width: 150 }}>Personne</th>
              <th className="px-1.5 py-2 text-right font-medium" style={{ width: 110 }}>Montant ฿</th>
              <th className="px-1.5 py-2 font-medium" style={{ width: 190 }}>Banque</th>
              <th className="px-1.5 py-2 font-medium">Commentaire</th>
              <th className="px-1.5 py-2 font-medium" style={{ width: 34 }} />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const invalid = rowInvalid(row);
              const personOptions = row.locationId ? peopleForLocation(row.locationId) : people;
              const bosses = personOptions.filter((p) => p.role === "boss");
              const associes = personOptions.filter((p) => p.role !== "boss");
              const bankOptions = banksForPerson(row.personId);
              return (
                <tr key={row.key} className="border-b border-(--line-2) last:border-0">
                  <td className="px-1 py-1">
                    <input
                      type="date"
                      className={`${GRID_INPUT} ${invalidClass(invalid.date)}`}
                      value={row.date}
                      onChange={(e) => updateRow(row.key, { date: e.target.value })}
                      disabled={saving}
                    />
                  </td>
                  <td className="px-1 py-1">
                    <select
                      className={`${GRID_INPUT} ${invalidClass(invalid.locationId)}`}
                      value={row.locationId}
                      onChange={(e) => selectLocation(row.key, e.target.value)}
                      disabled={saving}
                    >
                      <option value="">Shop…</option>
                      {locations.map((l) => (
                        <option key={l.id} value={l.id}>{shortShopName(l.name)}</option>
                      ))}
                    </select>
                  </td>
                  <td className="px-1 py-1">
                    <select
                      className={`${GRID_INPUT} ${invalidClass(invalid.personId)}`}
                      value={row.personId}
                      onChange={(e) => selectPerson(row.key, e.target.value)}
                      disabled={saving || !row.locationId}
                    >
                      <option value="">Personne…</option>
                      {bosses.length > 0 && (
                        <optgroup label="Boss">
                          {bosses.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                        </optgroup>
                      )}
                      {associes.length > 0 && (
                        <optgroup label="Associés">
                          {associes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                        </optgroup>
                      )}
                    </select>
                  </td>
                  <td className="px-1 py-1">
                    <input
                      type="number"
                      min={0}
                      step="any"
                      inputMode="numeric"
                      placeholder="100000"
                      className={`${GRID_INPUT} text-right font-mono tabular-nums ${invalidClass(invalid.amount)}`}
                      value={row.amount}
                      onChange={(e) => updateRow(row.key, { amount: e.target.value })}
                      disabled={saving}
                    />
                  </td>
                  <td className="px-1 py-1">
                    <select
                      className={`${GRID_INPUT} ${invalidClass(invalid.bank)}`}
                      value={row.bank}
                      onChange={(e) => updateRow(row.key, { bank: e.target.value })}
                      disabled={saving || !row.personId}
                    >
                      <option value="">Banque…</option>
                      {bankOptions.map((b) => (
                        <option key={b.value} value={b.value}>{b.text}</option>
                      ))}
                    </select>
                  </td>
                  <td className="px-1 py-1">
                    <input
                      type="text"
                      placeholder="Optionnel"
                      className={GRID_INPUT}
                      value={row.comment}
                      onChange={(e) => updateRow(row.key, { comment: e.target.value })}
                      disabled={saving}
                    />
                  </td>
                  <td className="px-1 py-1 text-right">
                    <button
                      type="button"
                      onClick={() => removeRow(row.key)}
                      disabled={saving}
                      className="text-(--fg-4) transition-colors hover:text-(--bad)"
                      aria-label={row.id ? "Supprimer ce dépôt" : "Supprimer cette ligne"}
                    >
                      <Trash2Icon className="size-3.5" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="mt-3">
        <Button variant="outline" size="sm" onClick={addRow} disabled={saving}>
          <PlusIcon />
          Ajouter une ligne
        </Button>
      </div>
      {gridError && <p className="mt-2 text-[12px] text-(--bad)">{gridError}</p>}
    </Drawer>
  );
}

// ── Section Dépôts — sous les coffres dans l'onglet Coffre ────────────
export function DirectionDeposits({ canManage = false }: { canManage?: boolean }) {
  // Les dépôts sont des virements enregistrés le jour même : la période
  // s'arrête à aujourd'hui (pas à la veille comme les accounting sheets).
  const today = useMemo(() => bangkokToday(), []);
  const defaultRange = useMemo(() => ({ from: monthStartToday(), to: today }), [today]);
  const [range, setRange] = useState(defaultRange);
  // Filtre shop propre à la section Dépôts — mono-shop, décorrélié de l'état
  // partagé (Vue d'ensemble / Détails gardent leur multi-sélection).
  // "" = toutes les boutiques.
  const [shopFilter, setShopFilter] = useState("");
  const [data, setData] = useState<DepositsData | null>(() =>
    depositsCache?.key === `${defaultRange.from}:${defaultRange.to}` ? depositsCache.data : null,
  );
  const [loading, setLoading] = useState(data === null);
  const [error, setError] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<Deposit | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const locations = data?.locations ?? [];

  const load = useCallback(
    async (from: string, to: string, signal?: AbortSignal) => {
      // Cache période : affichage immédiat si déjà chargé, refetch en fond.
      const key = `${from}:${to}`;
      const cached = depositsCache?.key === key ? depositsCache.data : null;
      if (cached) {
        setData(cached);
        setLoading(false);
      } else {
        setLoading(true);
      }
      setError(null);
      // Toujours toutes les boutiques : le filtre shop est appliqué côté
      // client (visibleDeposits), la sélection d'une boutique est donc
      // instantanée au lieu de refetcher (~2,5 s par clic).
      try {
        const res = await fetch(`/api/direction/deposits?from=${from}&to=${to}&locations=all`, { cache: "no-store", signal });
        if (!res.ok) {
          throw new Error(res.status === 403 ? "Vous n’avez pas accès à ces chiffres." : "Impossible de charger les dépôts.");
        }
        const json = (await res.json()) as DepositsData;
        depositsCache = { key, data: json };
        setData(json);
      } catch (loadError) {
        if ((loadError as Error).name !== "AbortError") {
          setError(loadError instanceof Error ? loadError.message : "Impossible de charger les dépôts.");
        }
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(range.from, range.to, controller.signal);
    return () => controller.abort();
  }, [range.from, range.to, load]);

  // Le shop filtré doit exister dans la liste (reconcilie après un rechargement).
  useEffect(() => {
    if (!shopFilter) return;
    if (locations.length > 0 && !locations.some((l) => l.id === shopFilter)) setShopFilter("");
  }, [locations.map((l) => l.id).join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  // Filtre boutique 100 % client sur les dépôts déjà chargés : changer de
  // boutique ne refetch pas, seul le changement de période le fait.
  const visibleDeposits = useMemo(() => {
    if (!data) return [];
    if (!shopFilter) return data.deposits;
    return data.deposits.filter((d) => d.locationId === shopFilter);
  }, [data, shopFilter]);

  // Cards par personne : bosses puis associés, triées par total décroissant.
  const personCards: PersonCard[] = useMemo(() => {
    if (!data) return [];
    const byPerson = new Map<string, Deposit[]>();
    for (const d of visibleDeposits) {
      const key = d.personId ?? d.person;
      const list = byPerson.get(key) ?? [];
      list.push(d);
      byPerson.set(key, list);
    }
    const nameById = new Map((data.people ?? []).map((p) => [p.id, p]));
    const cards: PersonCard[] = Array.from(byPerson.entries()).map(([key, deposits]) => {
      const known = nameById.get(key);
      return {
        name: known?.name ?? deposits[0]?.person ?? key,
        role: known?.role ?? null,
        deposits,
        total: deposits.reduce((s, d) => s + d.amount, 0),
      };
    });
    const order: Record<string, number> = { boss: 0, "associé": 1 };
    return cards.sort((a, b) => {
      const ra = a.role ? (order[a.role] ?? 2) : 2;
      const rb = b.role ? (order[b.role] ?? 2) : 2;
      if (ra !== rb) return ra - rb;
      return b.total - a.total;
    });
  }, [data, visibleDeposits]);

  function toggleDetail(name: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  function openAdd() {
    setEditing(null);
    setDrawerOpen(true);
  }

  function openEdit(deposit: Deposit) {
    setEditing(deposit);
    setDrawerOpen(true);
  }

  async function deleteDeposit(deposit: Deposit) {
    if (!window.confirm(`Supprimer le dépôt de ${fmtMoney(deposit.amount)} du ${dateLabel(deposit.entryDate, false)} (${deposit.person}) ?`)) return;
    setDeletingId(deposit.id);
    try {
      const res = await fetch(`/api/direction/deposits?id=${encodeURIComponent(deposit.id)}`, { method: "DELETE" });
      if (!res.ok) {
        const payload = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(payload?.error ?? "Suppression impossible.");
      }
      toast.success("Dépôt supprimé");
      void load(range.from, range.to);
    } catch (deleteError) {
      toast.error(deleteError instanceof Error ? deleteError.message : "Suppression impossible.");
    } finally {
      setDeletingId(null);
    }
  }

  if (loading && !data) {
    return (
      <div className="dir-stack">
        <div className="h-24 animate-pulse rounded-(--r-lg) border border-(--line) bg-(--surface-2)" />
        <LoadingView />
      </div>
    );
  }
  if (!data && error) {
    return (
      <Card className="gap-3 border-(--bad) bg-(--bad-soft)">
        <CardTitle>Les dépôts ne sont pas disponibles</CardTitle>
        <CardDescription className="text-(--bad)">{error}</CardDescription>
        <Button variant="secondary" className="w-fit" onClick={() => void load(range.from, range.to)}>Réessayer</Button>
      </Card>
    );
  }
  if (!data) return null;

  const periodTotal = visibleDeposits.reduce((s, d) => s + d.amount, 0);

  return (
    <div className="dir-stack">
      <div className="dir-section">
        <h2 className="dir-section-title">Dépôts</h2>
      </div>
      {/* Filtres sans carte : la période (et le bouton owner) sur la première
          ligne, les boutiques en dessous, le total à droite de la sélection.
          Le filtre boutiques est client-side : changer de shop est instantané. */}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <DateRangePicker
            value={range}
            onChange={(next) => setRange({ from: next.from, to: next.to })}
            today={today}
            language="fr"
            allTime
          />
          {canManage && (
            <Button className="ml-auto" onClick={openAdd}>
              <PlusIcon />
              Ajouter des dépôts
            </Button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {locations.length > 0 && (
            <ShopSingleSelect
              options={locations}
              value={shopFilter}
              onChange={setShopFilter}
              allowAll
              allLabel="Toutes les boutiques"
              getLabel={(loc) => shortShopName(loc.name)}
            />
          )}
          {visibleDeposits.length > 0 && (
            <span className="ml-auto text-[12px] text-(--fg-3)">
              Total période&nbsp;:{" "}
              <span className="font-mono font-semibold tabular-nums text-(--fg)">{fmtMoney(periodTotal)}</span>
              {" "}· {visibleDeposits.length} dépôt{visibleDeposits.length > 1 ? "s" : ""}
            </span>
          )}
        </div>
      </div>

      {/* Cards pleine largeur : une par personne, lues de haut en bas,
          le détail en tableau reste lisible sans rétrécir les colonnes. */}
      {personCards.length === 0 ? (
        <div className="dir-empty">Aucun dépôt sur la période sélectionnée</div>
      ) : (
        personCards.map((card) => (
          <div key={card.name} className="dir-panel">
            <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
              <div className="min-w-0">
                <h3 className="text-[14px] font-semibold text-(--fg)">{card.name}</h3>
                <p className="mt-0.5 text-[11px] text-(--fg-4)">
                  {card.deposits.length === 0
                    ? "Aucun dépôt sur la période"
                    : `${card.deposits.length} dépôt${card.deposits.length > 1 ? "s" : ""} · dernier le ${dateLabel(card.deposits[0].entryDate, false)}`}
                </p>
              </div>
              <div className="text-right">
                <span className="dir-equation-value" style={{ fontSize: "clamp(1.5rem, 2.4vw, 2.1rem)" }}>{fmtMoney(card.total)}</span>
                <p className="dir-equation-sub">Total période</p>
              </div>
            </div>
            {card.deposits.length > 0 && (
              <>
                <button
                  type="button"
                  className="inline-flex w-fit items-center gap-1 text-[12px] font-medium text-(--fg-3) hover:text-(--fg)"
                  onClick={() => toggleDetail(card.name)}
                  aria-expanded={expanded.has(card.name)}
                >
                  {expanded.has(card.name) ? "Masquer le détail" : `Voir le détail (${card.deposits.length})`}
                  <ChevronDownIcon className={`size-3.5 transition-transform ${expanded.has(card.name) ? "rotate-180" : ""}`} />
                </button>
                {expanded.has(card.name) && (
                  <div className="overflow-hidden rounded-(--r-sm) border border-(--line)">
                    <table className="w-full">
                      <thead>
                        <tr className="border-b border-(--line) bg-(--surface-2) text-left text-[10px] font-medium uppercase tracking-wide text-(--fg-4)">
                          <th className="px-3 py-2 font-medium" style={{ width: 96 }}>Date</th>
                          <th className="px-3 py-2 font-medium">Shop</th>
                          <th className="px-3 py-2 font-medium">Banque</th>
                          <th className="px-3 py-2 text-right font-medium" style={{ width: 110 }}>Montant</th>
                          {canManage && (
                            <th className="px-2 py-2 text-right font-medium" style={{ width: 64 }}>
                              <span className="sr-only">Actions</span>
                            </th>
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {card.deposits.map((d) => (
                          <tr key={d.id} className="border-b border-(--line-2) last:border-0">
                            <td className="px-3 py-2 text-[12px] whitespace-nowrap tabular-nums text-(--fg-2)">{dayLabel(d.entryDate)}</td>
                            <td className="px-3 py-2 text-[12px] text-(--fg-2)">
                              {shortShopName(d.locationName)}
                              {d.comment && <span className="mt-0.5 block text-[11px] italic text-(--fg-4)">« {d.comment} »</span>}
                            </td>
                            <td className="px-3 py-2 text-[12px] text-(--fg-2)">{d.bank}</td>
                            <td className="px-3 py-2 text-right font-mono text-[12px] font-semibold tabular-nums">{fmtMoney(d.amount)}</td>
                            {canManage && (
                              <td className="px-2 py-2 text-right">
                                <div className="flex justify-end gap-1">
                                  <button
                                    type="button"
                                    onClick={() => openEdit(d)}
                                    disabled={deletingId === d.id}
                                    className="text-(--fg-4) transition-colors hover:text-(--fg)"
                                    aria-label={`Modifier le dépôt du ${dayLabel(d.entryDate)}`}
                                  >
                                    <PencilIcon className="size-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void deleteDeposit(d)}
                                    disabled={deletingId === d.id}
                                    className="text-(--fg-4) transition-colors hover:text-(--bad)"
                                    aria-label={`Supprimer le dépôt du ${dayLabel(d.entryDate)}`}
                                  >
                                    <Trash2Icon className="size-3.5" />
                                  </button>
                                </div>
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </div>
        ))
      )}

      {canManage && (
        <DepositGridDrawer
          open={drawerOpen}
          onClose={() => {
            setDrawerOpen(false);
            setEditing(null);
          }}
          data={data}
          onSaved={() => void load(range.from, range.to)}
          editing={editing}
        />
      )}
    </div>
  );
}
