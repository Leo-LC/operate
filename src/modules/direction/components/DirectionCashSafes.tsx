"use client";

import { useCallback, useEffect, useState } from "react";
import { PencilIcon, RefreshCwIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Drawer } from "@/components/ui/drawer";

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
  setaside?: number;
  visibleDelta?: number;
}
interface CashSafesData {
  asOf: string;
  lastUpdatedAt?: string | null;
  shops: ShopSafes[];
}

/** Ligne du registre immuable /api/direction/cash-adjustments (owner only). */
interface AdjustmentRow {
  id: string;
  deltaVisible: number;
  deltaSetaside: number;
  comment: string | null;
  createdBy: string;
  createdAt: string;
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
  if (a.deltaSetaside > 0) return `Mis de côté ${fmtMoney(a.deltaSetaside)}`;
  if (a.deltaSetaside < 0) return `Réintégré ${fmtMoney(-a.deltaSetaside)}`;
  return a.deltaVisible > 0 ? `Ajouté ${fmtMoney(a.deltaVisible)} à l'affiché` : `Retiré ${fmtMoney(-a.deltaVisible)} de l'affiché`;
}

function authorLabel(email: string): string {
  return email.split("@")[0] || email;
}

/**
 * Modale d'ajustement du coffre affiché d'un shop (owner only).
 *
 * Registre immuable : chaque opération est une ligne ajoutée à
 * /api/direction/cash-adjustments ; une erreur se corrige par l'opération
 * inverse. Trois opérations :
 *  - Mettre de côté : l'argent reste dans le coffre réel mais disparaît de la
 *    fiche (mini-coffre) — évite que la direction veuille le récupérer.
 *  - Réintégrer : retour d'une partie du mini-coffre vers l'affiché.
 *  - Ajustement direct (signé) : corrige l'affiché sans toucher aux sheets
 *    (cash attendu pas encore visible, bug de saisie…).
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
  const [sideAmount, setSideAmount] = useState("");
  const [directAmount, setDirectAmount] = useState("");
  const [directComment, setDirectComment] = useState("");
  const [savingKind, setSavingKind] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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
    setSideAmount("");
    setDirectAmount("");
    setDirectComment("");
    setError(null);
    setHistory(null);
    const controller = new AbortController();
    void loadHistory(controller.signal);
    return () => controller.abort();
  }, [open, loadHistory]);

  async function submit(kind: "setaside" | "reintegrate" | "direct", amountRaw: string, comment?: string) {
    const amount = parseAmount(amountRaw);
    if (amount === null || (kind === "direct" ? amount === 0 : amount <= 0)) {
      setError("Montant invalide.");
      return;
    }
    if (kind === "reintegrate" && amount > (shop.setaside ?? 0) + 0.005) {
      setError(`Impossible : seulement ${fmtMoney(shop.setaside ?? 0)} de côté sur ce shop.`);
      return;
    }
    setSavingKind(kind);
    setError(null);
    try {
      const res = await fetch("/api/direction/cash-adjustments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ locationId: shop.locationId, kind, amount, comment: comment ?? null }),
      });
      if (!res.ok) {
        const payload = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(payload?.error ?? "Ajustement impossible.");
      }
      toast.success("Ajustement enregistré");
      setSideAmount("");
      setDirectAmount("");
      setDirectComment("");
      await loadHistory();
      onChanged();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Ajustement impossible.");
    } finally {
      setSavingKind(null);
    }
  }

  const real = shop.realCashSafe ?? 0;
  const setaside = shop.setaside ?? 0;
  const displayed = shop.cashSafe ?? real - setaside + (shop.visibleDelta ?? 0);

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={`Ajuster le coffre — ${shortShopName(shop.locationName)}`}
      description="L'argent mis de côté reste dans le coffre réel mais disparaît de la fiche. L'ajustement direct corrige le montant affiché sans toucher aux sheets."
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
          <p className="text-[10px] font-medium uppercase tracking-wide text-[var(--fg-4)]">Mis de côté</p>
          <p className="mt-1 font-mono text-[13px] font-semibold tabular-nums text-[var(--fg)]">{fmtMoney(setaside)}</p>
          <p className="text-[10px] text-[var(--fg-4)]">mini-coffre</p>
        </div>
        <div className="rounded-[var(--r-sm)] border border-[var(--line)] bg-[var(--surface-2)] px-3 py-2">
          <p className="text-[10px] font-medium uppercase tracking-wide text-[var(--fg-4)]">Affiché</p>
          <p className="mt-1 font-mono text-[13px] font-semibold tabular-nums text-[var(--fg)]">{fmtMoney(displayed)}</p>
          <p className="text-[10px] text-[var(--fg-4)]">sur la fiche</p>
        </div>
      </div>

      {/* Mini-coffre : mettre de côté / réintégrer */}
      <div className="mt-4">
        <p className="text-[11px] font-medium uppercase tracking-wide text-[var(--fg-4)]">Mettre de côté · réintégrer</p>
        <div className="mt-1.5 flex gap-2">
          <input
            type="text"
            inputMode="numeric"
            placeholder="100000"
            className={ADJ_INPUT}
            value={sideAmount}
            onChange={(e) => {
              setSideAmount(e.target.value);
              setError(null);
            }}
            disabled={savingKind !== null}
          />
          <Button size="sm" onClick={() => void submit("setaside", sideAmount)} disabled={savingKind !== null || parseAmount(sideAmount) === null}>
            Mettre de côté
          </Button>
          <Button size="sm" variant="outline" onClick={() => void submit("reintegrate", sideAmount)} disabled={savingKind !== null || setaside <= 0 || parseAmount(sideAmount) === null}>
            Réintégrer
          </Button>
        </div>
      </div>

      {/* Ajustement direct signé du montant affiché */}
      <div className="mt-4">
        <p className="text-[11px] font-medium uppercase tracking-wide text-[var(--fg-4)]">Ajustement direct de l&apos;affiché</p>
        <div className="mt-1.5 flex gap-2">
          <input
            type="text"
            inputMode="numeric"
            placeholder="+100000 ou −50000"
            className={`${ADJ_INPUT} font-mono tabular-nums`}
            value={directAmount}
            onChange={(e) => {
              setDirectAmount(e.target.value);
              setError(null);
            }}
            disabled={savingKind !== null}
          />
          <input
            type="text"
            placeholder="Commentaire (optionnel)"
            className={ADJ_INPUT}
            value={directComment}
            onChange={(e) => setDirectComment(e.target.value)}
            disabled={savingKind !== null}
          />
          <Button size="sm" onClick={() => void submit("direct", directAmount, directComment)} disabled={savingKind !== null || (parseAmount(directAmount) ?? 0) === 0}>
            Appliquer
          </Button>
        </div>
      </div>

      {error && <p className="mt-2 text-[12px] text-[var(--bad)]">{error}</p>}

      {/* Historique du registre (les 100 dernières opérations) */}
      <div className="mt-5">
        <p className="text-[11px] font-medium uppercase tracking-wide text-[var(--fg-4)]">Historique</p>
        {history === null ? (
          <p className="mt-2 text-[12px] text-[var(--fg-4)]">Chargement…</p>
        ) : history.length === 0 ? (
          <p className="mt-2 text-[12px] text-[var(--fg-4)]">Aucun ajustement pour ce shop</p>
        ) : (
          <div className="mt-2 max-h-64 overflow-y-auto rounded-[var(--r-sm)] border border-[var(--line)]">
            <ul>
              {history.map((a) => (
                <li key={a.id} className="border-b border-[var(--line-2)] px-3 py-2 last:border-0">
                  <p className="text-[12px] font-medium text-[var(--fg)]">
                    {adjustmentLabel(a)}
                    {a.comment && <span className="font-normal italic text-[var(--fg-3)]"> · « {a.comment} »</span>}
                  </p>
                  <p className="text-[10px] text-[var(--fg-4)]">
                    {dateTimeLabel(a.createdAt)} · {authorLabel(a.createdBy)}
                  </p>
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
  const [data, setData] = useState<CashSafesData | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [adjustShopId, setAdjustShopId] = useState<string | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/direction/cash-safes", { cache: "no-store", signal });
      if (!res.ok) {
        throw new Error(res.status === 403 ? "Vous n’avez pas accès à ces chiffres." : "Impossible de charger le coffre.");
      }
      setData((await res.json()) as CashSafesData);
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
          <div key={shop.locationId} className="dir-panel" style={{ gap: 6 }}>
            <div className="flex items-center justify-between gap-2">
              <h3 className="truncate text-[13px] font-semibold text-[var(--fg)]">{shortShopName(shop.locationName)}</h3>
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
              {/* Mention owner only : la direction ne doit pas savoir ce qui a été mis de côté. */}
              {canAdjust && (shop.setaside ?? 0) > 0 && (
                <span className="block text-[var(--fg-3)]">dont {fmtMoney(shop.setaside ?? 0)} de côté</span>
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
