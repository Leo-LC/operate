"use client";

import { useCallback, useEffect, useState } from "react";
import { PencilIcon, RefreshCwIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Drawer } from "@/components/ui/drawer";
import { shopColorKeyForOption, shopColorStyle } from "@/lib/shop-colors";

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
function dateTimeLabel(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
}
function shortShopName(name: string): string {
  return name.replace(/^Capybara Coffee\s*/i, "").trim() || name;
}

// ── Types mirroring /api/direction/cash-safes ─────────────────────────
interface ShopSafes {
  locationId: string;
  locationName: string;
  cashSafe: number | null;
  cashSafeDate: string | null;
  updatedAt?: string | null;
  // Owner only — détail des ajustements (jamais sérialisé pour les autres rôles).
  realCashSafe?: number | null;
  totalDelta?: number;
}
interface CashSafesData {
  asOf: string;
  lastUpdatedAt?: string | null;
  shops: ShopSafes[];
}

/** Ligne du registre /api/direction/cash-adjustments (owner only). */
interface AdjustmentRow {
  id: string;
  delta: number;
  comment: string | null;
  createdBy: string;
  createdAt: string;
  updatedBy?: string | null;
  updatedAt?: string | null;
}

function LoadingView() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-label="Chargement du coffre">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="h-32 animate-pulse rounded-[var(--r-lg)] border border-[var(--line)] bg-[var(--surface-2)]" />
      ))}
    </div>
  );
}

// Cache module : le composant est démonté à chaque changement d'onglet —
// sans cache, chaque retour sur l'onglet refetch tout. On réaffiche
// immédiatement les données déjà chargées et on revalide en arrière-plan.
let cashSafesCache: CashSafesData | null = null;

// ── Modale d'ajustement (owner) ──────────────────────────────────────
const ADJ_INPUT =
  "w-full rounded-[var(--r-sm)] border border-[var(--line)] bg-[var(--surface-2)] px-2 py-1.5 text-[12px] text-[var(--fg)] outline-none transition-colors focus:border-[var(--accent)] focus:bg-[var(--surface)]";

/** "200 000" / "200,000" / "200000" / "−50000" → nombre (null si non parsable). */
function parseAmount(value: string): number | null {
  const cleaned = value.replace(/[\s,]/g, "");
  if (!cleaned || cleaned === "-") return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

function adjustmentLabel(a: AdjustmentRow): string {
  return `Ajustement ${a.delta > 0 ? "+" : ""}${fmtMoney(a.delta)}`;
}

function authorLabel(email: string): string {
  return email.split("@")[0] || email;
}

/**
 * Modale d'ajustement du coffre affiché d'un shop (owner only).
 *
 * Un seul mécanisme : un ajustement signé (delta) sur le montant affiché,
 * sans jamais altérer les Google Sheets. Retirer 200k de trésorerie de la
 * fiche = −200000 (le cash reste dans le coffre réel) ; corriger un bug de
 * sheet ou anticiper du cash attendu = ±X. Le registre est modifiable :
 * chaque ligne de l'historique peut être éditée (PATCH) ou supprimée
 * (DELETE) — corriger sans avoir à passer par l'opération inverse.
 */
function CashAdjustModal({
  shop,
  open,
  onClose,
  onChanged,
}: {
  shop: ShopSafes;
  open: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [history, setHistory] = useState<AdjustmentRow[] | null>(null);
  const [amount, setAmount] = useState("");
  const [comment, setComment] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Édition d'une ligne existante du registre (id édité + préremplissage).
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editAmount, setEditAmount] = useState("");
  const [editComment, setEditComment] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadHistory = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await fetch(`/api/direction/cash-adjustments?locationId=${encodeURIComponent(shop.locationId)}`, { cache: "no-store", signal });
      if (!res.ok) throw new Error("history");
      const json = (await res.json()) as { adjustments: AdjustmentRow[] };
      setHistory(json.adjustments);
    } catch (loadError) {
      if ((loadError as Error).name !== "AbortError") setHistory([]);
    }
  }, [shop.locationId]);

  useEffect(() => {
    if (!open) return;
    setAmount("");
    setComment("");
    setError(null);
    setHistory(null);
    setEditingId(null);
    const controller = new AbortController();
    void loadHistory(controller.signal);
    return () => controller.abort();
  }, [open, loadHistory]);

  function openEdit(a: AdjustmentRow) {
    setEditingId(a.id);
    // Montant brut ("−200000" signé, parsable par parseAmount) + commentaire.
    setEditAmount(String(a.delta));
    setEditComment(a.comment ?? "");
    setError(null);
  }

  function closeEdit() {
    setEditingId(null);
    setEditAmount("");
    setEditComment("");
  }

  async function saveEdit() {
    if (!editingId) return;
    const delta = parseAmount(editAmount);
    if (delta === null || delta === 0) {
      setError("Montant invalide (non nul).");
      return;
    }
    setSavingEdit(true);
    setError(null);
    try {
      const res = await fetch("/api/direction/cash-adjustments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: editingId, amount: delta, comment: editComment || null }),
      });
      if (!res.ok) {
        const payload = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(payload?.error ?? "Modification impossible.");
      }
      toast.success("Ajustement modifié");
      closeEdit();
      await loadHistory();
      onChanged();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Modification impossible.");
    } finally {
      setSavingEdit(false);
    }
  }

  async function deleteAdjustment(a: AdjustmentRow) {
    if (!window.confirm(`Supprimer l'ajustement ${adjustmentLabel(a)} ?`)) return;
    setDeletingId(a.id);
    setError(null);
    try {
      const res = await fetch(`/api/direction/cash-adjustments?id=${encodeURIComponent(a.id)}`, { method: "DELETE" });
      if (!res.ok) {
        const payload = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(payload?.error ?? "Suppression impossible.");
      }
      toast.success("Ajustement supprimé");
      if (editingId === a.id) closeEdit();
      await loadHistory();
      onChanged();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Suppression impossible.");
    } finally {
      setDeletingId(null);
    }
  }

  async function submit() {
    const delta = parseAmount(amount);
    if (delta === null || delta === 0) {
      setError("Montant invalide (non nul, ex. −200000 pour retirer de l'affiché).");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/direction/cash-adjustments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ locationId: shop.locationId, amount: delta, comment: comment || null }),
      });
      if (!res.ok) {
        const payload = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(payload?.error ?? "Ajustement impossible.");
      }
      toast.success("Ajustement enregistré");
      setAmount("");
      setComment("");
      await loadHistory();
      onChanged();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Ajustement impossible.");
    } finally {
      setSaving(false);
    }
  }

  const real = shop.realCashSafe ?? 0;
  const totalDelta = shop.totalDelta ?? 0;
  const displayed = shop.cashSafe ?? real + totalDelta;

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={`Ajuster le coffre — ${shortShopName(shop.locationName)}`}
      description="Mouvement virtuel : ajuste le montant affiché sans jamais altérer les Google Sheets. Chaque ligne de l'historique peut être modifiée ou supprimée."
      width={520}
      footer={
        <div className="ml-auto">
          <Button variant="ghost" onClick={onClose}>Fermer</Button>
        </div>
      }
    >
      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-[var(--r-sm)] border border-[var(--line)] bg-[var(--surface-2)] px-3 py-2">
          <p className="text-[10px] font-medium uppercase tracking-wide text-[var(--fg-4)]">Réel (sheets)</p>
          <p className="mt-1 font-mono text-[13px] font-semibold tabular-nums text-[var(--fg)]">{fmtMoney(real)}</p>
          {shop.cashSafeDate && <p className="text-[10px] text-[var(--fg-4)]">au {dateLabel(shop.cashSafeDate, false)}</p>}
        </div>
        <div className="rounded-[var(--r-sm)] border border-[var(--line)] bg-[var(--surface-2)] px-3 py-2">
          <p className="text-[10px] font-medium uppercase tracking-wide text-[var(--fg-4)]">Ajustement</p>
          <p className="mt-1 font-mono text-[13px] font-semibold tabular-nums text-[var(--fg)]">
            {totalDelta === 0 ? "—" : `${totalDelta > 0 ? "+" : ""}${fmtMoney(totalDelta)}`}
          </p>
          <p className="text-[10px] text-[var(--fg-4)]">virtuel</p>
        </div>
        <div className="rounded-[var(--r-sm)] border border-[var(--line)] bg-[var(--surface-2)] px-3 py-2">
          <p className="text-[10px] font-medium uppercase tracking-wide text-[var(--fg-4)]">Affiché</p>
          <p className="mt-1 font-mono text-[13px] font-semibold tabular-nums text-[var(--fg)]">{fmtMoney(displayed)}</p>
          <p className="text-[10px] text-[var(--fg-4)]">sur la fiche</p>
        </div>
      </div>

      {/* Ajustement signé unique : le mouvement est virtuel, les sheets intactes */}
      <div className="mt-4">
        <p className="text-[11px] font-medium uppercase tracking-wide text-[var(--fg-4)]">Ajuster le montant affiché</p>
        <div className="mt-1.5 flex gap-2">
          <input
            type="text"
            inputMode="numeric"
            placeholder="−200000 ou +100000"
            className={`${ADJ_INPUT} font-mono tabular-nums`}
            value={amount}
            onChange={(e) => {
              setAmount(e.target.value);
              setError(null);
            }}
            disabled={saving}
          />
          <input
            type="text"
            placeholder="Raison (optionnel)"
            className={ADJ_INPUT}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            disabled={saving}
          />
          <Button size="sm" onClick={() => void submit()} disabled={saving || (parseAmount(amount) ?? 0) === 0}>
            Appliquer
          </Button>
        </div>
      </div>

      {error && <p className="mt-2 text-[12px] text-[var(--bad)]">{error}</p>}

      {/* Historique du registre (les 100 dernières opérations) */}
      <div className="mt-5">
        <p className="text-[11px] font-medium uppercase tracking-wide text-[var(--fg-4)]">Historique · modifier ou supprimer au survol</p>
        {history === null ? (
          <p className="mt-2 text-[12px] text-[var(--fg-4)]">Chargement…</p>
        ) : history.length === 0 ? (
          <p className="mt-2 text-[12px] text-[var(--fg-4)]">Aucun ajustement pour ce shop</p>
        ) : (
          <div className="mt-2 max-h-64 overflow-y-auto rounded-[var(--r-sm)] border border-[var(--line)]">
            <ul>
              {history.map((a) => (
                <li
                  key={a.id}
                  className="group relative border-b border-[var(--line-2)] px-3 py-2 last:border-0"
                >
                  {editingId === a.id ? (
                    /* Édition inline : mêmes champs que la saisie, préremplis. */
                    <div className="flex flex-col gap-1.5">
                      <div className="flex gap-2">
                        <input
                          type="text"
                          inputMode="numeric"
                          aria-label="Montant de l'ajustement"
                          className={`${ADJ_INPUT} font-mono tabular-nums`}
                          value={editAmount}
                          onChange={(e) => setEditAmount(e.target.value)}
                          disabled={savingEdit}
                        />
                        <input
                          type="text"
                          placeholder="Raison (optionnel)"
                          className={ADJ_INPUT}
                          value={editComment}
                          onChange={(e) => setEditComment(e.target.value)}
                          disabled={savingEdit}
                        />
                      </div>
                      <div className="flex justify-end gap-2">
                        <Button size="sm" variant="ghost" onClick={closeEdit} disabled={savingEdit}>
                          Annuler
                        </Button>
                        <Button size="sm" onClick={() => void saveEdit()} disabled={savingEdit || (parseAmount(editAmount) ?? 0) === 0}>
                          Enregistrer
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <p className="text-[12px] font-medium text-[var(--fg)]">
                        {adjustmentLabel(a)}
                        {a.comment && <span className="font-normal italic text-[var(--fg-3)]"> · « {a.comment} »</span>}
                      </p>
                      <p className="text-[10px] text-[var(--fg-4)]">
                        {dateTimeLabel(a.createdAt)} · {authorLabel(a.createdBy)}
                        {a.updatedAt && ` · modifié le ${dateTimeLabel(a.updatedAt)} par ${authorLabel(a.updatedBy ?? "")}`}
                      </p>
                      <div className="absolute right-2 top-2 flex gap-1 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
                        <button
                          type="button"
                          onClick={() => openEdit(a)}
                          aria-label={`Modifier l'ajustement ${fmtMoney(a.delta)}`}
                          title="Modifier"
                          className="rounded-[var(--r-sm)] p-1.5 text-[var(--fg-4)] transition-colors hover:bg-[var(--row-hover)] hover:text-[var(--fg)]"
                          disabled={deletingId !== null}
                        >
                          <PencilIcon className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteAdjustment(a)}
                          aria-label={`Supprimer l'ajustement ${fmtMoney(a.delta)}`}
                          title="Supprimer"
                          className="rounded-[var(--r-sm)] p-1.5 text-[var(--fg-4)] transition-colors hover:bg-[var(--bad-soft)] hover:text-[var(--bad)]"
                          disabled={deletingId !== null}
                        >
                          <Trash2Icon className="size-3.5" />
                        </button>
                      </div>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Drawer>
  );
}

/** Tab Coffre — uniquement l'état du coffre de chaque boutique à date. */
export function DirectionCashSafes({ canSync = false, canAdjust = false }: { canSync?: boolean; canAdjust?: boolean }) {
  const [data, setData] = useState<CashSafesData | null>(cashSafesCache);
  const [loading, setLoading] = useState(cashSafesCache === null);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [adjustShopId, setAdjustShopId] = useState<string | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    if (!cashSafesCache) setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/direction/cash-safes", { cache: "no-store", signal });
      if (!res.ok) {
        throw new Error(res.status === 403 ? "Vous n’avez pas accès à ces chiffres." : "Impossible de charger le coffre.");
      }
      const json = (await res.json()) as CashSafesData;
      cashSafesCache = json;
      setData(json);
    } catch (loadError) {
      if ((loadError as Error).name !== "AbortError") {
        setError(loadError instanceof Error ? loadError.message : "Impossible de charger le coffre.");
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

  /**
   * Owner only — réimporte les accounting sheets dans daily_entries (le même
   * chemin que le cron quotidien de midi), puis recharge les cartes. Pour les
   * autres rôles, le bouton est masqué : le libellé « Données mises à jour
   * le … » suffit en lecture.
   */
  async function syncSheets() {
    setSyncing(true);
    try {
      const res = await fetch("/api/accounting/import-sheets/all", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        total_inserted?: number;
        failed_count?: number;
      };
      if (!res.ok) {
        toast.error(json.error ?? "Impossible de mettre à jour les montants.");
        return;
      }
      const inserted = json.total_inserted ?? 0;
      if ((json.failed_count ?? 0) > 0) {
        toast.error(`Mise à jour partielle : ${inserted} ligne(s) ajoutée(s), ${json.failed_count} boutique(s) en échec.`);
      } else {
        toast.success(inserted > 0 ? `Sheets importées — ${inserted} ligne(s) mise(s) à jour.` : "Sheets déjà à jour.");
      }
      await load();
    } finally {
      setSyncing(false);
    }
  }

  if (loading && !data) return <LoadingView />;
  if (!data && error) {
    return (
      <Card className="gap-3 border-[var(--bad)] bg-[var(--bad-soft)]">
        <CardTitle>Le coffre n’est pas disponible</CardTitle>
        <CardDescription className="text-[var(--bad)]">{error}</CardDescription>
        <Button variant="secondary" className="w-fit" onClick={() => void load()}>Réessayer</Button>
      </Card>
    );
  }
  if (!data) return <div className="dir-empty">Pas de données</div>;

  // Le shop ajusté est relu depuis data : après chaque opération, le reload
  // parent rafraîchit les trois compteurs sans fermer la modale.
  const adjustShop = adjustShopId ? (data.shops.find((s) => s.locationId === adjustShopId) ?? null) : null;

  return (
    <div className="dir-stack">
      <div className="dir-section">
        <h2 className="dir-section-title">Cash</h2>
      </div>
      <div className="flex items-center justify-end gap-3">
        {data.lastUpdatedAt && (
          <span className="text-[11px] text-[var(--fg-4)]">
            Données mises à jour le {dateTimeLabel(data.lastUpdatedAt)}
          </span>
        )}
        {canSync && (
          <Button onClick={() => void syncSheets()} disabled={syncing || loading}>
            <RefreshCwIcon className={syncing || loading ? "animate-spin" : ""} />
            Mettre à jour les montants
          </Button>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {data.shops.map((shop) => (
          <div
            key={shop.locationId}
            className="dir-panel shop-card"
            style={{ gap: 6, ...shopColorStyle(shopColorKeyForOption(shop.locationName, shop.locationId)) ?? undefined }}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex min-w-0 items-center gap-2 truncate text-[13px] font-semibold text-[var(--fg)]">
                <span className="shop-dot" style={shopColorStyle(shopColorKeyForOption(shop.locationName, shop.locationId)) ?? undefined} aria-hidden="true" />
                {shortShopName(shop.locationName)}
              </h3>
              {canAdjust && (
                <button
                  type="button"
                  onClick={() => setAdjustShopId(shop.locationId)}
                  className="shrink-0 text-[var(--fg-4)] transition-colors hover:text-[var(--fg)]"
                  aria-label={`Ajuster le coffre de ${shortShopName(shop.locationName)}`}
                  title="Ajuster le coffre (owner)"
                >
                  <PencilIcon className="size-3.5" />
                </button>
              )}
            </div>
            <span className={`dir-equation-value ${shop.cashSafe === null ? "opacity-40" : ""}`} style={{ fontSize: "clamp(1.5rem, 2.4vw, 2.1rem)" }}>
              {shop.cashSafe === null ? "Non renseigné" : fmtMoney(shop.cashSafe)}
            </span>
            <p className="text-[11px] text-[var(--fg-4)]">
              {shop.cashSafeDate ? `Coffre au ${dateLabel(shop.cashSafeDate, false)}` : "Aucune saisie de coffre"}
              {/* Mention owner only : la direction ne doit pas voir les retraits virtuels. */}
              {canAdjust && (shop.totalDelta ?? 0) !== 0 && (
                <span className="block text-[var(--fg-3)]">ajusté de {fmtMoney(shop.totalDelta ?? 0)}</span>
              )}
            </p>
          </div>
        ))}
      </div>

      {canAdjust && adjustShop && (
        <CashAdjustModal
          shop={adjustShop}
          open={adjustShop !== null}
          onClose={() => setAdjustShopId(null)}
          onChanged={() => void load()}
        />
      )}
    </div>
  );
}
