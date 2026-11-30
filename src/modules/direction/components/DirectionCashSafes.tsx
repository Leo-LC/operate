"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCwIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";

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
}
interface CashSafesData {
  asOf: string;
  lastUpdatedAt?: string | null;
  shops: ShopSafes[];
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

/** Tab Coffre — uniquement l'état du coffre de chaque boutique à date. */
export function DirectionCashSafes({ canSync = false }: { canSync?: boolean }) {
  const [data, setData] = useState<CashSafesData | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
          <Button variant="success" onClick={() => void syncSheets()} disabled={syncing || loading}>
            <RefreshCwIcon className={syncing || loading ? "animate-spin" : ""} />
            Mettre à jour les montants
          </Button>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {data.shops.map((shop) => (
          <div key={shop.locationId} className="dir-panel" style={{ gap: 6 }}>
            <h3 className="truncate text-[13px] font-semibold text-[var(--fg)]">{shortShopName(shop.locationName)}</h3>
            <span className={`dir-equation-value ${shop.cashSafe === null ? "opacity-40" : ""}`} style={{ fontSize: "clamp(1.5rem, 2.4vw, 2.1rem)" }}>
              {shop.cashSafe === null ? "Non renseigné" : fmtMoney(shop.cashSafe)}
            </span>
            <p className="text-[11px] text-[var(--fg-4)]">
              {shop.cashSafeDate ? `Coffre au ${dateLabel(shop.cashSafeDate, false)}` : "Aucune saisie de coffre"}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}
