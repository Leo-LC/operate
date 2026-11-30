/**
 * Cache module des settings scheduling (near-static : palette, pause par
 * défaut, horaires d'ouverture). Retire une requête à chaque flip de
 * semaine/mois dans les vues Weekly et Annual.
 *
 * Invalidé par SettingsClient après un PATCH local ; un changement fait par
 * un autre admin apparaît au prochain rechargement complet de la page.
 *
 * Typé `any` volontairement : les consommateurs (WeeklyViewClient,
 * AnnualGridClient) lisaient déjà la réponse brute de r.json() sans typage.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
let settingsCache: { data: any } | null = null;

export async function fetchSchedulingSettings(): Promise<any | null> {
  if (settingsCache) return settingsCache.data;
  try {
    const res = await fetch("/api/scheduling/settings");
    const data = res.ok ? await res.json() : null;
    if (data) settingsCache = { data };
    return data;
  } catch {
    return null;
  }
}

export function invalidateSchedulingSettings(): void {
  settingsCache = null;
}
