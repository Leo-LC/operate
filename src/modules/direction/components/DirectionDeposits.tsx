"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDownIcon, PlusIcon, RefreshCwIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Drawer } from "@/components/ui/drawer";
import { DateRangePicker, ShopMultiSelect, SingleDatePicker, bangkokToday, monthStartToday, reconcileShopMulti } from "@/components/ui/filters";
import { Pill } from "@/components/ui/pill";
import { useDirectionShops } from "@/modules/direction/lib/useDirectionPeriod";
import { DEPOSIT_BANKS, DEPOSIT_PEOPLE, peopleForShop, type DepositPerson } from "@/modules/direction/config";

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
  person: string;
  bank: string;
  amount: number;
  comment: string | null;
}
interface DepositsData {
  period: { from: string; to: string };
  locations: { id: string; name: string }[];
  deposits: Deposit[];
}

interface PersonCard {
  name: string;
  role: DepositPerson["role"] | null;
  deposits: Deposit[];
  total: number;
}

function LoadingView() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-label="Chargement des dépôts">
      {Array.from({ length: 5 }).map((_, i) => (
        <div key={i} className="h-36 animate-pulse rounded-[var(--r-lg)] border border-[var(--line)] bg-[var(--surface-2)]" />
      ))}
    </div>
  );
}

// ── Formulaire de saisie (owner) ─────────────────────────────────────
interface FormState {
  date: string;
  locationId: string;
  person: string;
  amount: string;
  bank: string;
  comment: string;
}

const INPUT_CLASS =
  "w-full rounded-[var(--r-sm)] border border-[var(--line-strong)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--fg)] outline-none transition-colors focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent)] disabled:opacity-60";

function FieldLabel({ children }: { children: React.ReactNode }) {
  return <span className="text-[10px] font-medium uppercase tracking-wide text-[var(--fg-4)]">{children}</span>;
}

function DepositDrawer({
  open,
  onClose,
  locations,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  locations: { id: string; name: string }[];
  onSaved: () => void;
}) {
  const yesterday = useMemo(() => {
    const [y, m, d] = bangkokToday().split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
  }, []);
  const [form, setForm] = useState<FormState>({ date: yesterday, locationId: "", person: "", amount: "", bank: "", comment: "" });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const selectedLocation = locations.find((l) => l.id === form.locationId);
  const allowedPeople = selectedLocation ? peopleForShop(selectedLocation.name) : DEPOSIT_PEOPLE;
  const bosses = allowedPeople.filter((p) => p.role === "boss");
  const associes = allowedPeople.filter((p) => p.role === "associé");

  function set(patch: Partial<FormState>) {
    setForm((f) => ({ ...f, ...patch }));
    setFormError(null);
  }

  function selectLocation(locationId: string) {
    const nextLocation = locations.find((l) => l.id === locationId);
    const stillAllowed = nextLocation ? peopleForShop(nextLocation.name).some((p) => p.name === form.person) : true;
    // Un shop ne concerne que certaines personnes : on vide la personne si elle
    // n'est plus proposée, pour éviter les coquilles.
    set({ locationId, person: stillAllowed ? form.person : "" });
  }

  async function save(keepOpen: boolean) {
    if (!form.date || !form.locationId || !form.person || !form.bank) {
      setFormError("Date, shop, personne et banque sont obligatoires.");
      return;
    }
    const amount = Number(form.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setFormError("Montant invalide.");
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const res = await fetch("/api/direction/deposits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entryDate: form.date,
          locationId: form.locationId,
          person: form.person,
          bank: form.bank,
          amount,
          comment: form.comment,
        }),
      });
      if (!res.ok) {
        const payload = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(payload?.error ?? "Enregistrement impossible.");
      }
      toast.success(`Dépôt enregistré — ${form.person} · ${fmtMoney(amount)}`);
      onSaved();
      if (keepOpen) {
        // Saisie en série : on garde date, shop et banque, on vide le reste.
        set({ person: "", amount: "", comment: "" });
      } else {
        onClose();
      }
    } catch (saveError) {
      setFormError(saveError instanceof Error ? saveError.message : "Enregistrement impossible.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Ajouter un dépôt"
      description="Virement versé sur le compte d'un boss ou associé."
      width={420}
      footer={
        <>
          <Button variant="outline" onClick={() => void save(true)} disabled={saving}>
            Enregistrer + nouveau
          </Button>
          <Button onClick={() => void save(false)} disabled={saving}>
            Enregistrer
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5">
          <FieldLabel>Date</FieldLabel>
          <SingleDatePicker value={form.date} onChange={(v) => set({ date: v })} disabled={saving} />
        </label>
        <label className="flex flex-col gap-1.5">
          <FieldLabel>Shop</FieldLabel>
          <select className={INPUT_CLASS} value={form.locationId} onChange={(e) => selectLocation(e.target.value)} disabled={saving}>
            <option value="">Choisir un shop…</option>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>{shortShopName(l.name)}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1.5">
          <FieldLabel>Personne</FieldLabel>
          <select className={INPUT_CLASS} value={form.person} onChange={(e) => set({ person: e.target.value })} disabled={saving || !form.locationId}>
            <option value="">Choisir une personne…</option>
            {bosses.length > 0 && (
              <optgroup label="Boss">
                {bosses.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
              </optgroup>
            )}
            {associes.length > 0 && (
              <optgroup label="Associés">
                {associes.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
              </optgroup>
            )}
          </select>
          {form.locationId && <span className="text-[11px] text-[var(--fg-4)]">Personnes du shop uniquement — évite les coquilles.</span>}
        </label>
        <label className="flex flex-col gap-1.5">
          <FieldLabel>Montant (฿)</FieldLabel>
          <input
            className={INPUT_CLASS}
            type="number"
            min={0}
            step="any"
            inputMode="numeric"
            placeholder="Ex. 100000"
            value={form.amount}
            onChange={(e) => set({ amount: e.target.value })}
            disabled={saving}
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <FieldLabel>Banque</FieldLabel>
          <select className={INPUT_CLASS} value={form.bank} onChange={(e) => set({ bank: e.target.value })} disabled={saving}>
            <option value="">Choisir une banque…</option>
            {DEPOSIT_BANKS.map((b) => (
              <option key={b} value={b}>{b}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1.5">
          <FieldLabel>Commentaire</FieldLabel>
          <input
            className={INPUT_CLASS}
            type="text"
            placeholder="Optionnel"
            value={form.comment}
            onChange={(e) => set({ comment: e.target.value })}
            disabled={saving}
          />
        </label>
        {formError && <p className="text-[12px] text-[var(--bad)]">{formError}</p>}
      </div>
    </Drawer>
  );
}

/** Facade : SingleDatePicker expose une API string propre (YYYY-MM-DD). */

// ── Section Dépôts — sous les coffres dans l'onglet Coffre ────────────
export function DirectionDeposits({ canManage = false }: { canManage?: boolean }) {
  // Les dépôts sont des virements enregistrés le jour même : la période
  // s'arrête à aujourd'hui (pas à la veille comme les accounting sheets).
  const today = useMemo(() => bangkokToday(), []);
  const defaultRange = useMemo(() => ({ from: monthStartToday(), to: today }), [today]);
  const [range, setRange] = useState(defaultRange);
  const { selectedShops, setSelectedShops } = useDirectionShops();
  const [data, setData] = useState<DepositsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const locations = data?.locations ?? [];

  const load = useCallback(
    async (from: string, to: string, signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      const locParam = selectedShops.length > 0 ? selectedShops.join(",") : "all";
      try {
        const res = await fetch(`/api/direction/deposits?from=${from}&to=${to}&locations=${locParam}`, { cache: "no-store", signal });
        if (!res.ok) {
          throw new Error(res.status === 403 ? "Vous n’avez pas accès à ces chiffres." : "Impossible de charger les dépôts.");
        }
        setData((await res.json()) as DepositsData);
      } catch (loadError) {
        if ((loadError as Error).name !== "AbortError") {
          setError(loadError instanceof Error ? loadError.message : "Impossible de charger les dépôts.");
        }
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [selectedShops],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(range.from, range.to, controller.signal);
    return () => controller.abort();
  }, [range.from, range.to, load]);

  useEffect(() => {
    if (locations.length === 0) return;
    if (selectedShops.length === 0) return;
    const filtered = reconcileShopMulti(selectedShops, locations.map((l) => l.id));
    if (filtered.length !== selectedShops.length) setSelectedShops(filtered);
  }, [locations.map((l) => l.id).join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  // Cards par personne : config d'abord (bosses puis associés), puis toute
  // personne inconnue trouvée dans les données, triées par total décroissant.
  const personCards: PersonCard[] = useMemo(() => {
    if (!data) return [];
    const byPerson = new Map<string, Deposit[]>();
    for (const d of data.deposits) {
      const list = byPerson.get(d.person) ?? [];
      list.push(d);
      byPerson.set(d.person, list);
    }
    const names = new Set<string>(DEPOSIT_PEOPLE.map((p) => p.name));
    for (const name of Array.from(byPerson.keys())) names.add(name);
    const roleOf = (name: string): DepositPerson["role"] | null => DEPOSIT_PEOPLE.find((p) => p.name === name)?.role ?? null;
    const cards: PersonCard[] = Array.from(names).map((name) => {
      const deposits = byPerson.get(name) ?? [];
      return { name, role: roleOf(name), deposits, total: deposits.reduce((s, d) => s + d.amount, 0) };
    });
    const order = { boss: 0, "associé": 1 };
    return cards.sort((a, b) => {
      const ra = a.role ? order[a.role] : 2;
      const rb = b.role ? order[b.role] : 2;
      if (ra !== rb) return ra - rb;
      return b.total - a.total;
    });
  }, [data]);

  function toggleDetail(name: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  if (loading && !data) {
    return (
      <div className="dir-stack">
        <div className="h-24 animate-pulse rounded-[var(--r-lg)] border border-[var(--line)] bg-[var(--surface-2)]" />
        <LoadingView />
      </div>
    );
  }
  if (!data && error) {
    return (
      <Card className="gap-3 border-[var(--bad)] bg-[var(--bad-soft)]">
        <CardTitle>Les dépôts ne sont pas disponibles</CardTitle>
        <CardDescription className="text-[var(--bad)]">{error}</CardDescription>
        <Button variant="secondary" className="w-fit" onClick={() => void load(range.from, range.to)}>Réessayer</Button>
      </Card>
    );
  }
  if (!data) return null;

  return (
    <div className="dir-stack">
      <div className="dir-panel">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="dir-panel-title">Dépôts aux boss &amp; associés</h3>
            <p className="mt-0.5 text-[11px] text-[var(--fg-4)]">Montants versés sur leurs comptes en banque</p>
          </div>
          <div className="flex items-center gap-2">
            {canManage && (
              <Button variant="secondary" onClick={() => setDrawerOpen(true)}>
                <PlusIcon />
                Ajouter un dépôt
              </Button>
            )}
            <Button variant="ghost" size="icon" onClick={() => void load(range.from, range.to)} disabled={loading} aria-label="Actualiser les dépôts">
              <RefreshCwIcon className={loading ? "animate-spin" : ""} />
            </Button>
          </div>
        </div>
        <div className="flex flex-col gap-3">
          <DateRangePicker
            value={range}
            onChange={(next) => setRange({ from: next.from, to: next.to })}
            today={today}
            language="fr"
          />
          {locations.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              <ShopMultiSelect
                options={locations}
                selected={selectedShops}
                onChange={setSelectedShops}
                allLabel="Toutes les boutiques"
                getLabel={(loc) => shortShopName(loc.name)}
              />
            </div>
          )}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {personCards.map((card) => (
          <div key={card.name} className="dir-panel" style={{ gap: 6 }}>
            <div className="flex items-center justify-between gap-3">
              <h3 className="truncate text-[13px] font-semibold text-[var(--fg)]">{card.name}</h3>
              <Pill tone={card.role === "boss" ? "bronze" : card.role === "associé" ? "neutral" : "neutral"} size="sm">
                {card.role === "boss" ? "Boss" : card.role === "associé" ? "Associé" : "—"}
              </Pill>
            </div>
            <span className="dir-equation-value" style={{ fontSize: "clamp(1.5rem, 2.4vw, 2.1rem)" }}>{fmtMoney(card.total)}</span>
            <p className="text-[11px] text-[var(--fg-4)]">
              {card.deposits.length === 0
                ? "Aucun dépôt sur la période"
                : `${card.deposits.length} dépôt${card.deposits.length > 1 ? "s" : ""} · dernier le ${dateLabel(card.deposits[0].entryDate, false)}`}
            </p>
            {card.deposits.length > 0 && (
              <>
                <button
                  type="button"
                  className="inline-flex w-fit items-center gap-1 text-[12px] font-medium text-[var(--fg-3)] hover:text-[var(--fg)]"
                  onClick={() => toggleDetail(card.name)}
                  aria-expanded={expanded.has(card.name)}
                >
                  {expanded.has(card.name) ? "Masquer le détail" : "Voir le détail"}
                  <ChevronDownIcon className={`size-3.5 transition-transform ${expanded.has(card.name) ? "rotate-180" : ""}`} />
                </button>
                {expanded.has(card.name) && (
                  <div className="divide-y divide-[var(--line)] rounded-[var(--r-sm)] bg-[var(--surface-2)] px-3 py-1">
                    {card.deposits.map((d) => (
                      <div key={d.id} className="flex items-start justify-between gap-3 py-2">
                        <div className="min-w-0">
                          <p className="text-[12px] text-[var(--fg-2)]">
                            {dayLabel(d.entryDate)} · {shortShopName(d.locationName)} · {d.bank}
                          </p>
                          {d.comment && <p className="truncate text-[11px] italic text-[var(--fg-4)]">« {d.comment} »</p>}
                        </div>
                        <span className="shrink-0 font-mono text-[12px] font-semibold tabular-nums">{fmtMoney(d.amount)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        ))}
      </div>

      {canManage && (
        <DepositDrawer
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          locations={locations}
          onSaved={() => void load(range.from, range.to)}
        />
      )}
    </div>
  );
}
