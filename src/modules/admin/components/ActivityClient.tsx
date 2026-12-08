"use client";

import { Fragment, useMemo, useState } from "react";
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

  const [hidden, setHidden] = useState<Set<string>>(() => new Set());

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
              <div style={{ display: "flex", flexDirection: "column" }}>
                {visible.map((d) => (
                  <div
                    key={d.key}
                    style={{
                      padding: "14px 16px",
                      borderTop: "1px solid var(--line-2)",
                      display: "flex",
                      flexDirection: "column",
                      gap: 10,
                    }}
                  >
                    {/* en-tête personne */}
                    <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
                      <strong style={{ fontSize: 13, color: "var(--fg)" }}>{shortName(d.email)}</strong>
                      <span style={{ fontSize: 11, color: "var(--fg-4)" }}>
                        {d.activeDays} jour{d.activeDays > 1 ? "s" : ""} actif{d.activeDays > 1 ? "s" : ""} · {d.totalVisits} visite{d.totalVisits > 1 ? "s" : ""} de module{d.totalVisits > 1 ? "s" : ""} · dernière visite{" "}
                        {d.lastSeen ? (
                          <span className="mono">{bangkokDateTime(d.lastSeen)}</span>
                        ) : (
                          "—"
                        )}
                      </span>
                    </div>

                    {d.modules.length === 0 ? (
                      <span style={{ fontSize: 12, color: "var(--fg-4)" }}>Aucune visite détaillée.</span>
                    ) : (
                      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                        <thead>
                          <tr style={{ color: "var(--fg-4)", fontSize: 11, textAlign: "left" }}>
                            <th style={{ fontWeight: 500, paddingBottom: 4 }}>Module</th>
                            <th style={{ fontWeight: 500, paddingBottom: 4 }}>Table / page</th>
                            <th style={{ fontWeight: 500, paddingBottom: 4, textAlign: "right" }}>Visites</th>
                            <th style={{ fontWeight: 500, paddingBottom: 4, textAlign: "right" }}>Dernière visite</th>
                          </tr>
                        </thead>
                        <tbody>
                          {d.modules.map((m) => (
                            <Fragment key={`${d.key}:${m.module}`}>
                              <tr>
                                <td style={{ padding: "4px 0", color: "var(--fg)", fontWeight: 600 }}>
                                  {humanize(m.module)}
                                </td>
                                <td style={{ padding: "4px 0", color: "var(--fg-4)" }}>—</td>
                                <td style={{ padding: "4px 0", textAlign: "right", color: "var(--fg)" }} className="mono">
                                  {m.visits}
                                </td>
                                <td style={{ padding: "4px 0", textAlign: "right", color: "var(--fg-3)" }} className="mono">
                                  {bangkokDateTime(m.last)}
                                </td>
                              </tr>
                              {m.pages.map((p) => (
                                <tr key={`${d.key}:${m.module}:${p.page}`}>
                                  <td />
                                  <td style={{ padding: "2px 0 4px", color: "var(--fg-3)" }}>
                                    <span
                                      style={{
                                        background: "var(--bg-2)",
                                        border: "1px solid var(--line)",
                                        borderRadius: "var(--r-sm)",
                                        padding: "0 6px",
                                        fontSize: 11,
                                      }}
                                      className="mono"
                                    >
                                      {pageLabel(m.module, p.page)}
                                    </span>
                                  </td>
                                  <td style={{ padding: "2px 0 4px", textAlign: "right", color: "var(--fg)" }} className="mono">
                                    {p.visits}
                                  </td>
                                  <td style={{ padding: "2px 0 4px", textAlign: "right", color: "var(--fg-3)" }} className="mono">
                                    {bangkokDateTime(p.last)}
                                  </td>
                                </tr>
                              ))}
                            </Fragment>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
