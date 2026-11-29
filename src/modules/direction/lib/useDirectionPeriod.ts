"use client";

import { useEffect, useState } from "react";
import { bangkokYesterday, monthStartToday } from "@/components/ui/filters/dates";

const PERIOD_KEY = "direction-period";
const SHOPS_KEY = "direction-shops";

// La journée en cours n'est jamais attendue dans les sheets comptables (remplis
// à J+1 le matin) : la période est donc bornée à la veille.
function defaultRange() {
  const to = bangkokYesterday();
  const monthStart = monthStartToday();
  // Le 1er du mois, la veille est dans le mois précédent — on ne part pas dans le futur.
  return { from: monthStart > to ? to : monthStart, to };
}

/** Borne une plage enregistrée à la veille (jamais la journée en cours). */
function clampRange(range: { from: string; to: string }) {
  const maxYesterday = defaultRange().to;
  if (range.to > maxYesterday) return { from: range.from > maxYesterday ? maxYesterday : range.from, to: maxYesterday };
  return range;
}

export function useDirectionPeriod() {
  const [from, setFrom] = useState(() => {
    if (typeof window !== "undefined") {
      try {
        const raw = localStorage.getItem(PERIOD_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as { from: string; to: string };
          if (parsed.from && parsed.to) return clampRange(parsed).from;
        }
      } catch {}
    }
    return defaultRange().from;
  });
  const [to, setTo] = useState(() => {
    if (typeof window !== "undefined") {
      try {
        const raw = localStorage.getItem(PERIOD_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as { from: string; to: string };
          if (parsed.from && parsed.to) return clampRange(parsed).to;
        }
      } catch {}
    }
    return defaultRange().to;
  });

  // sync to localStorage when from/to change
  useEffect(() => {
    try {
      localStorage.setItem(PERIOD_KEY, JSON.stringify({ from, to }));
      // dispatch event for other tabs/components to sync
      window.dispatchEvent(new CustomEvent("direction-period-change", { detail: { from, to } }));
    } catch {}
  }, [from, to]);

  // listen for changes from other components
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail as { from: string; to: string };
      if (detail.from !== from || detail.to !== to) {
        setFrom(detail.from);
        setTo(detail.to);
      }
    };
    window.addEventListener("direction-period-change", handler as EventListener);
    const storageHandler = (e: StorageEvent) => {
      if (e.key === PERIOD_KEY && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue) as { from: string; to: string };
          setFrom(parsed.from);
          setTo(parsed.to);
        } catch {}
      }
    };
    window.addEventListener("storage", storageHandler);
    return () => {
      window.removeEventListener("direction-period-change", handler as EventListener);
      window.removeEventListener("storage", storageHandler);
    };
  }, [from, to]);

  return { from, to, setFrom, setTo, setRange: (f: string, t: string) => { setFrom(f); setTo(t); } };
}

export function useDirectionShops() {
  const [selectedShops, setSelectedShops] = useState<string[]>(() => {
    if (typeof window !== "undefined") {
      try {
        const raw = localStorage.getItem(SHOPS_KEY);
        if (raw) return JSON.parse(raw) as string[];
      } catch {}
    }
    return [];
  });

  useEffect(() => {
    try {
      localStorage.setItem(SHOPS_KEY, JSON.stringify(selectedShops));
      window.dispatchEvent(new CustomEvent("direction-shops-change", { detail: selectedShops }));
    } catch {}
  }, [selectedShops]);

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail as string[];
      setSelectedShops(detail);
    };
    window.addEventListener("direction-shops-change", handler as EventListener);
    return () => window.removeEventListener("direction-shops-change", handler as EventListener);
  }, []);

  return { selectedShops, setSelectedShops };
}
