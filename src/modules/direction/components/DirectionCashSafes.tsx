"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCwIcon } from "lucide-react";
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
function shortShopName(name: string): string {
  return name.replace(/^Capybara Coffee\s*/i, "").trim() || name;
}

// ── Types mirroring /api/direction/cash-safes ─────────────────────────
interface ShopSafes {
  locationId: string;
  locationName: string;
  cashSafe: number | null;
  cashSafeDate: string | null;
}
interface CashSafesData {
  asOf: string;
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
export function DirectionCashSafes() {
  const [data, setData] = useState<CashSafesData | null>(null);
  const [loading, setLoading] = useState(true);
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
      <div className="flex justify-end">
        <Button variant="secondary" onClick={() => void load()} disabled={loading}>
          <RefreshCwIcon className={loading ? "animate-spin" : ""} />
          Actualiser
        </Button>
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
