"use client";

import { useMemo, useState } from "react";
import type { ActivityRow, PageVisitRow } from "@/app/api/admin/activity/route";
import { bangkokDates } from "@/lib/dates";

/** Last `count` Bangkok dates, oldest first. */
function bangkokDays(count: number): string[] {
  return bangkokDates(count).reverse();
}

function bangkokDateTime(iso: string): string {
  return new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Asia/Bangkok",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

function shortName(email: string | null): string {
  if (!email) return "Quelqu'un";
  const local = email.split("@")[0];
  return local
    .split(/[._-]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

function humanize(key: string): string {
  return key
    .split(/[_-]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

/** Direction tabs are client-side state — use their real labels. */
const DIRECTION_TAB_LABELS: Record<string, string> = {
  loyverse: "Loyverse",
  coffre: "Cash & Dépôts",
  overview: "Vue d'ensemble",
  comparaison: "Comparaison",
  daily: "Résultat quotidien",
  details: "Détails",
  end_of_month: "Fin de mois",
};

function pageLabel(moduleKey: string, pageKey: string): string {
  if (moduleKey === "direction" && DIRECTION_TAB_LABELS[pageKey]) {
    return DIRECTION_TAB_LABELS[pageKey];
  }
  return humanize(pageKey);
}

type VisitRow = { label: string; visits: number; last: string };

/** Aplatit module → pages en une liste de visites triée de la plus récente
 *  à la plus ancienne. Un module sans page détaillée garde son nom. */
function flattenVisits(modules: ModuleDetail[]): VisitRow[] {
  const out: VisitRow[] = [];
  for (const m of modules) {
    if (m.pages.length === 0) {
      out.push({ label: humanize(m.module), visits: m.visits, last: m.last });
    } else {
      for (const p of m.pages) {
        out.push({ label: pageLabel(m.module, p.page), visits: p.visits, last: p.last });
      }
    }
  }
  return out.sort((a, b) => (a.last < b.last ? 1 : -1));
}

function level(count: number): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0) return 0;
  if (count === 1) return 1;
  if (count <= 2) return 2;
  if (count <= 3) return 3;
  return 4;
}

const OPACITIES = ["", "0.25", "0.45", "0.7", "1"];

/** La section « Détail par utilisateur » ne suit que ces personnes.
 *  La heatmap reste complète (tous les utilisateurs). */
const DETAIL_EMAILS = new Set([
  "christophe@capybaracoffeethailand.com",
  "lyes@capybaracoffeethailand.com",
]);

type ModuleDetail = {
  module: string;
  visits: number;
  last: string;
  pages: Array<{ page: string; visits: number; last: string }>;
};

type UserDetail = {
  key: string;
  email: string;
  activeDays: number;
  totalVisits: number;
  lastSeen: string | null;
  modules: ModuleDetail[];
};

export function ActivityClient({
  rows,
  pageRows = [],
}: {
  rows: ActivityRow[];
  pageRows?: PageVisitRow[];
}) {
  const days = useMemo(() => bangkokDays(30), []);

  const { users, perUserDay } = useMemo(() => {
    const seen = new Map<string, { email: string; last: string }>();
    const grid = new Map<string, Map<string, Set<string>>>();
    for (const r of rows) {
      const key = r.user_email ?? r.user_id ?? "?";
      const prev = seen.get(key);
      if (!prev || r.last_seen_at > prev.last) {
        seen.set(key, { email: r.user_email ?? "—", last: r.last_seen_at });
      }
      let byDay = grid.get(key);
      if (!byDay) {
        byDay = new Map();
        grid.set(key, byDay);
      }
      let mods = byDay.get(r.visited_on);
      if (!mods) {
        mods = new Set();
        byDay.set(r.visited_on, mods);
      }
      mods.add(r.module_key);
    }
    const ordered = Array.from(seen.entries()).sort((a, b) => (a[1].last < b[1].last ? 1 : -1));
    return { users: ordered, perUserDay: grid };
  }, [rows]);

  // Per-user breakdown: connections (active days + module loads) and, inside each
  // module, the sub-page / table they actually opened (direction tabs, …).
  const details = useMemo<UserDetail[]>(() => {
    const map = new Map<
      string,
      UserDetail & {
        daySet: Set<string>;
        moduleMap: Map<string, ModuleDetail & { pageMap: Map<string, { visits: number; last: string }> }>;
      }
    >();

    const ensure = (email: string | null, userId: string | null) => {
      const key = email ?? userId ?? "?";
      let d = map.get(key);
      if (!d) {
        d = {
          key,
          email: email ?? "—",
          activeDays: 0,
          totalVisits: 0,
          lastSeen: null,
          modules: [],
          daySet: new Set(),
          moduleMap: new Map(),
        };
        map.set(key, d);
      }
      return d;
    };

    const touch = (d: { lastSeen: string | null }, at: string) => {
      if (!d.lastSeen || at > d.lastSeen) d.lastSeen = at;
    };

    for (const r of rows) {
      const d = ensure(r.user_email, r.user_id);
      d.daySet.add(r.visited_on);
      d.totalVisits += r.visit_count ?? 1;
      touch(d, r.last_seen_at);
      let m = d.moduleMap.get(r.module_key);
      if (!m) {
        m = { module: r.module_key, visits: 0, last: r.last_seen_at, pages: [], pageMap: new Map() };
        d.moduleMap.set(r.module_key, m);
      }
      m.visits += r.visit_count ?? 1;
      if (r.last_seen_at > m.last) m.last = r.last_seen_at;
    }

    for (const r of pageRows) {
      const d = ensure(r.user_email, r.user_id);
      touch(d, r.last_seen_at);
      let m = d.moduleMap.get(r.module_key);
      if (!m) {
        m = { module: r.module_key, visits: 0, last: r.last_seen_at, pages: [], pageMap: new Map() };
        d.moduleMap.set(r.module_key, m);
      }
      if (r.last_seen_at > m.last) m.last = r.last_seen_at;
      let p = m.pageMap.get(r.page_key);
      if (!p) {
        p = { visits: 0, last: r.last_seen_at };
        m.pageMap.set(r.page_key, p);
      }
      p.visits += r.visit_count ?? 1;
      if (r.last_seen_at > p.last) p.last = r.last_seen_at;
    }

    return Array.from(map.values())
      .map((d) => {
        const modules = Array.from(d.moduleMap.values())
          .map((m) => ({
            module: m.module,
            visits: m.visits,
            last: m.last,
            pages: Array.from(m.pageMap.entries())
              .map(([page, p]) => ({ page, visits: p.visits, last: p.last }))
              .sort((a, b) => b.visits - a.visits || (a.last < b.last ? 1 : -1)),
          }))
          .sort((a, b) => b.visits - a.visits || (a.last < b.last ? 1 : -1));
        return {
          key: d.key,
          email: d.email,
          activeDays: d.daySet.size,
          totalVisits: d.totalVisits,
          lastSeen: d.lastSeen,
          modules,
        };
      })
      .sort((a, b) => (a.lastSeen ?? "") < (b.lastSeen ?? "") ? 1 : -1);
  }, [rows, pageRows]);

  // Filtre de la section détail : seules les personnes listées dans
  // DETAIL_EMAILS apparaissent (sélecteur + tableaux). La heatmap est
  // calculée séparément à partir de `rows` et n'est pas affectée.
  const detailUsers = useMemo(
    () => details.filter((d) => DETAIL_EMAILS.has(d.email.toLowerCase())),
    [details],
  );

  /** Historique jour par jour (bouton « Dérouler l'historique ») :
   *  user → jour → libellé (page si connue, sinon module) → visites.
   *  Un module a un détail de page ce jour-là ? Le rollup module est écarté
   *  pour ne pas compter la visite deux fois. */
  const historyByUser = useMemo(() => {
    const pageDayKeys = new Set<string>();
    const map = new Map<string, Map<string, Map<string, number>>>();
    const userKey = (email: string | null, userId: string | null) => email ?? userId ?? "?";

    const bump = (uk: string, day: string, label: string, count: number) => {
      let byDay = map.get(uk);
      if (!byDay) {
        byDay = new Map();
        map.set(uk, byDay);
      }
      let labels = byDay.get(day);
      if (!labels) {
        labels = new Map();
        byDay.set(day, labels);
      }
      labels.set(label, (labels.get(label) ?? 0) + count);
    };

    for (const r of pageRows) {
      const uk = userKey(r.user_email, r.user_id);
      pageDayKeys.add(`${uk}|${r.module_key}|${r.visited_on}`);
      bump(uk, r.visited_on, pageLabel(r.module_key, r.page_key), r.visit_count ?? 1);
    }
    for (const r of rows) {
      const uk = userKey(r.user_email, r.user_id);
      if (pageDayKeys.has(`${uk}|${r.module_key}|${r.visited_on}`)) continue;
      bump(uk, r.visited_on, humanize(r.module_key), r.visit_count ?? 1);
    }
    return map;
  }, [rows, pageRows]);

  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

  const toggleHistory = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const toggleUser = (key: string) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const visible = detailUsers.filter((d) => !hidden.has(d.key));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      {/* ── Grille 30 jours ── */}
      <section
        style={{
          borderRadius: "var(--r-lg)",
          border: "1px solid var(--line)",
          background: "var(--surface)",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            padding: "12px 16px",
            borderBottom: "1px solid var(--line)",
            background: "var(--bg-2)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <h3 style={{ fontSize: 13, fontWeight: 600, color: "var(--fg)" }}>
            Activity — last 30 days
          </h3>
          <span style={{ fontSize: 11, color: "var(--fg-4)" }}>
            1 square = 1 day · intensity = number of modules visited
          </span>
        </div>
        {users.length === 0 ? (
          <div style={{ padding: 24, textAlign: "center", fontSize: 13, color: "var(--fg-4)" }}>
            No visits recorded in this period. The grid fills up as soon as
            someone browses the site.
          </div>
        ) : (
          <div style={{ overflowX: "auto", padding: 16 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 640 }}>
              {/* day labels */}
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <div style={{ width: 140, flexShrink: 0 }} />
                <div style={{ display: "flex", gap: 4, flex: 1 }}>
                  {days.map((d) => (
                    <div key={d} style={{ flex: 1, textAlign: "center", fontSize: 9, color: "var(--fg-4)" }} className="mono">
                      {d.slice(8)}
                    </div>
                  ))}
                </div>
              </div>
              {users.map(([key, info]) => {
                const byDay = perUserDay.get(key);
                const activeDays = days.filter((d) => (byDay?.get(d)?.size ?? 0) > 0).length;
                return (
                  <div key={key} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <div
                      style={{
                        width: 140,
                        flexShrink: 0,
                        fontSize: 12,
                        color: "var(--fg)",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                      title={info.email}
                    >
                      {shortName(info.email)}
                      <span style={{ marginLeft: 6, fontSize: 10, color: "var(--fg-4)" }} className="mono">
                        {activeDays}j
                      </span>
                    </div>
                    <div style={{ display: "flex", gap: 4, flex: 1 }}>
                      {days.map((d) => {
                        const count = byDay?.get(d)?.size ?? 0;
                        const lv = level(count);
                        const mods = Array.from(byDay?.get(d) ?? []).join(", ");
                        return (
                          <div
                            key={d}
                            title={
                              count > 0
                                ? `${shortName(info.email)} — ${d} : ${count} module(s) (${mods})`
                                : `${shortName(info.email)} — ${d} : aucune visite`
                            }
                            style={{
                              flex: 1,
                              aspectRatio: "1",
                              minWidth: 0,
                              borderRadius: 3,
                              border: "1px solid var(--line-2)",
                              background:
                                lv === 0 ? "var(--bg-2)" : `color-mix(in srgb, var(--accent) ${Number(OPACITIES[lv]) * 100}%, transparent)`,
                            }}
                          />
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 4, marginTop: 12, fontSize: 10, color: "var(--fg-4)" }}>
              <span>Moins</span>
              {[0, 1, 2, 3, 4].map((lv) => (
                <div
                  key={lv}
                  style={{
                    width: 12,
                    height: 12,
                    borderRadius: 3,
                    border: "1px solid var(--line-2)",
                    background:
                      lv === 0 ? "var(--bg-2)" : `color-mix(in srgb, var(--accent) ${Number(OPACITIES[lv]) * 100}%, transparent)`,
                  }}
                />
              ))}
              <span>Plus</span>
            </div>
          </div>
        )}
      </section>

      {/* ── Détail par utilisateur ── */}
      <section
        style={{
          borderRadius: "var(--r-lg)",
          border: "1px solid var(--line)",
          background: "var(--surface)",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            padding: "12px 16px",
            borderBottom: "1px solid var(--line)",
            background: "var(--bg-2)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <h3 style={{ fontSize: 13, fontWeight: 600, color: "var(--fg)" }}>
            Détail par utilisateur — 30 derniers jours
          </h3>
          <span style={{ fontSize: 11, color: "var(--fg-4)" }}>
            Cochez les personnes dont vous voulez voir l’activité
          </span>
        </div>

        {detailUsers.length === 0 ? (
          <div style={{ padding: 24, textAlign: "center", fontSize: 13, color: "var(--fg-4)" }}>
            Aucune visite enregistrée pour les personnes suivies sur cette période.
          </div>
        ) : (
          <>
            {/* ── Sélecteur de personnes ── */}
            <div
              style={{
                padding: "10px 16px",
                borderBottom: "1px solid var(--line)",
                display: "flex",
                alignItems: "center",
                gap: 8,
                flexWrap: "wrap",
              }}
            >
              {detailUsers.map((d) => (
                <label
                  key={d.key}
                  title={d.email}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    fontSize: 12,
                    color: hidden.has(d.key) ? "var(--fg-4)" : "var(--fg)",
                    border: "1px solid var(--line)",
                    background: hidden.has(d.key) ? "var(--bg-2)" : "var(--bg)",
                    borderRadius: "var(--r-full, 999px)",
                    padding: "3px 10px",
                    cursor: "pointer",
                    userSelect: "none",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={!hidden.has(d.key)}
                    onChange={() => toggleUser(d.key)}
                    style={{ accentColor: "var(--accent)", margin: 0 }}
                  />
                  {shortName(d.email)}
                </label>
              ))}
              <span style={{ flex: 1 }} />
              <button
                type="button"
                onClick={() => setHidden(new Set())}
                style={{ fontSize: 11, color: "var(--fg-3)", background: "none", border: "none", cursor: "pointer", padding: 0 }}
              >
                Tout afficher
              </button>
              <button
                type="button"
                onClick={() => setHidden(new Set(detailUsers.map((d) => d.key)))}
                style={{ fontSize: 11, color: "var(--fg-3)", background: "none", border: "none", cursor: "pointer", padding: 0 }}
              >
                Tout masquer
              </button>
            </div>

            {visible.length === 0 ? (
              <div style={{ padding: 24, textAlign: "center", fontSize: 13, color: "var(--fg-4)" }}>
                Personne n’est affichée — cochez une personne ci-dessus.
              </div>
            ) : (
              /* Côte à côte quand la place le permet, empilé sur petit écran. */
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))",
                  gap: 0,
                }}
              >
                {visible.map((d, idx) => {
                  const visits = flattenVisits(d.modules);
                  const history = historyByUser.get(d.key) ?? new Map<string, Map<string, number>>();
                  const historyDays = Array.from(history.entries()).sort((a, b) => (a[0] < b[0] ? 1 : -1));
                  const isExpanded = expanded.has(d.key);
                  return (
                    <div
                      key={d.key}
                      style={{
                        padding: "14px 16px",
                        borderTop: "1px solid var(--line-2)",
                        /* séparateur vertical entre les colonnes d'utilisateurs */
                        borderLeft: idx > 0 ? "1px solid var(--line)" : undefined,
                        display: "flex",
                        flexDirection: "column",
                        gap: 10,
                        minWidth: 0,
                      }}
                    >
                      {/* en-tête personne + total cumulé */}
                      <div
                        style={{
                          display: "flex",
                          alignItems: "baseline",
                          justifyContent: "space-between",
                          gap: 10,
                        }}
                      >
                        <strong style={{ fontSize: 13, color: "var(--fg)" }}>{shortName(d.email)}</strong>
                        <span style={{ fontSize: 11, color: "var(--fg-4)" }} className="mono">
                          {d.totalVisits} visites
                        </span>
                      </div>

                      {visits.length === 0 ? (
                        <span style={{ fontSize: 12, color: "var(--fg-4)" }}>Aucune visite détaillée.</span>
                      ) : (
                        <table
                          style={{
                            width: "100%",
                            borderCollapse: "collapse",
                            fontSize: 12,
                            border: "1px solid var(--line)",
                          }}
                        >
                          <thead>
                            <tr>
                              <th
                                style={{
                                  fontWeight: 600,
                                  fontSize: 11,
                                  color: "var(--fg-4)",
                                  background: "var(--bg-2)",
                                  textAlign: "left",
                                  padding: "6px 10px",
                                  borderBottom: "1px solid var(--line)",
                                }}
                              >
                                Dernière visite
                              </th>
                              <th
                                style={{
                                  fontWeight: 600,
                                  fontSize: 11,
                                  color: "var(--fg-4)",
                                  background: "var(--bg-2)",
                                  textAlign: "left",
                                  padding: "6px 10px",
                                  borderBottom: "1px solid var(--line)",
                                  borderLeft: "1px solid var(--line)",
                                }}
                              >
                                Page visitée
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {visits.map((row, rowIdx) => (
                              <tr key={`${d.key}:${row.label}`}>
                                <td
                                  style={{
                                    padding: "6px 10px",
                                    color: "var(--fg-3)",
                                    whiteSpace: "nowrap",
                                    borderBottom:
                                      rowIdx === visits.length - 1 ? "none" : "1px solid var(--line-2)",
                                  }}
                                  className="mono"
                                >
                                  {bangkokDateTime(row.last)}
                                </td>
                                <td
                                  style={{
                                    padding: "6px 10px",
                                    color: "var(--fg-3)",
                                    borderLeft: "1px solid var(--line-2)",
                                    borderBottom:
                                      rowIdx === visits.length - 1 ? "none" : "1px solid var(--line-2)",
                                  }}
                                >
                                  <span
                                    style={{
                                      background: "var(--bg-2)",
                                      border: "1px solid var(--line)",
                                      borderRadius: "var(--r-sm)",
                                      padding: "0 6px",
                                      fontSize: 11,
                                    }}
                                  >
                                    {row.label}
                                  </span>
                                  <span
                                    style={{ marginLeft: 6, fontSize: 11, color: "var(--fg-4)" }}
                                    className="mono"
                                  >
                                    ×{row.visits}
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}

                      {/* Historique déroulé : jour par jour, chaque page
                          visitée avec son compteur (au-delà du groupage). */}
                      {historyDays.length > 0 && (
                        <div>
                          <button
                            type="button"
                            onClick={() => toggleHistory(d.key)}
                            style={{
                              fontSize: 11,
                              color: "var(--fg-3)",
                              background: "none",
                              border: "none",
                              cursor: "pointer",
                              padding: 0,
                            }}
                            className="hover:text-(--fg)!"
                          >
                            {isExpanded ? "▾" : "▸"} Dérouler l&apos;historique ({historyDays.length}{" "}
                            jour{historyDays.length > 1 ? "s" : ""})
                          </button>
                          {isExpanded && (
                            <ul
                              style={{
                                margin: "8px 0 0",
                                padding: 0,
                                listStyle: "none",
                                display: "flex",
                                flexDirection: "column",
                                gap: 6,
                                maxHeight: 320,
                                overflowY: "auto",
                              }}
                            >
                              {historyDays.map(([day, labels]) => (
                                <li
                                  key={day}
                                  style={{
                                    display: "flex",
                                    alignItems: "baseline",
                                    gap: 8,
                                    fontSize: 12,
                                    color: "var(--fg-3)",
                                  }}
                                >
                                  <span
                                    className="mono"
                                    style={{ flexShrink: 0, color: "var(--fg-4)", fontSize: 11 }}
                                  >
                                    {day.slice(8)}/{day.slice(5, 7)}
                                  </span>
                                  <span style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                                    {Array.from(labels.entries())
                                      .sort((a, b) => b[1] - a[1])
                                      .map(([label, count]) => (
                                        <span
                                          key={label}
                                          style={{
                                            background: "var(--bg-2)",
                                            border: "1px solid var(--line)",
                                            borderRadius: "var(--r-sm)",
                                            padding: "0 6px",
                                            fontSize: 11,
                                          }}
                                        >
                                          {label}
                                          <span
                                            className="mono"
                                            style={{ marginLeft: 4, color: "var(--fg-4)", fontSize: 10 }}
                                          >
                                            ×{count}
                                          </span>
                                        </span>
                                      ))}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
