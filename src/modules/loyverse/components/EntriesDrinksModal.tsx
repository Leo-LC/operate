"use client";

import * as React from "react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { ImageDownIcon, FileTextIcon, ArrowLeftIcon, Loader2Icon, HistoryIcon, AlertTriangleIcon, ChevronDownIcon } from "lucide-react";
import { toast } from "sonner";
import {
  Bar,
  BarChart,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  ReferenceLine,
} from "recharts";
import { EntriesDrinksExportCard, type EntriesDrinksRow } from "./EntriesDrinksExportCard";
import { Drawer } from "@/components/ui/drawer";
import { PillButton } from "@/components/ui/pill-button";
import type { AuditedReceipt } from "@/modules/loyverse/lib/receipts-audit";

function fmtTHBShort(n: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "THB", maximumFractionDigits: 0 }).format(n);
}

function bucketLabel(bucket: string): string {
  switch (bucket) {
    case "drinks":
      return "Boisson";
    case "ticket":
      return "Entrée";
    case "snack":
      return "Animal Food";
    case "goodies":
      return "Merch";
    case "surcharge":
      return "Frais";
    default:
      return "Non classé";
  }
}

function bucketColor(bucket: string): string {
  switch (bucket) {
    case "drinks":
      return "var(--bronze)";
    case "ticket":
      return "var(--info)";
    case "goodies":
      return "var(--warn)";
    case "snack":
      return "var(--good)";
    default:
      return "var(--fg-4)";
  }
}

/** "28 Nov 2026" or "1 – 7 Nov 2026" */
export function formatPeriodLabel(start: string, end: string): string {
  const fmt = (d: string) =>
    new Date(`${d}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  return start === end ? fmt(end) : `${fmt(start)} – ${fmt(end)}`;
}

function drinksPct(drinks: number, entries: number): string {
  if (!Number.isFinite(drinks) || !Number.isFinite(entries) || entries <= 0) return "—";
  return `${Math.round((drinks / entries) * 100)}%`;
}

/** Numeric uptake rate for sorting; shops without entries rank last. */
function uptakeRate(drinks: number, entries: number): number {
  if (entries <= 0) return Number.POSITIVE_INFINITY;
  return drinks / entries;
}

type ApiReportRow = {
  period_start: string;
  period_end: string;
  shop: string;
  entries: number;
  drinks: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  generated_at: string;
};

export interface HistoryGroup {
  periodStart: string;
  periodEnd: string;
  /** Instantané immuable : horodatage de la génération. */
  generatedAt: string;
  label: string;
  rows: EntriesDrinksRow[];
  totalEntries: number;
  totalDrinks: number;
}

function generationTimeLabel(generatedAt: string): string {
  return new Date(generatedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

function groupFrom(rows: EntriesDrinksRow[], periodStart: string, periodEnd: string, generatedAt: string): HistoryGroup {
  // % croissant : les shops sous la règle "1 drink par personne" (prise
  // faible) en premier ; ceux sans entrées en dernier.
  const sorted = [...rows].sort((a, b) => uptakeRate(a.drinks, a.entries) - uptakeRate(b.drinks, b.entries));
  return {
    periodStart,
    periodEnd,
    generatedAt,
    label: `${formatPeriodLabel(periodStart, periodEnd)} · ${generationTimeLabel(generatedAt)}`,
    rows: sorted,
    totalEntries: sorted.reduce((s, r) => s + r.entries, 0),
    totalDrinks: sorted.reduce((s, r) => s + r.drinks, 0),
  };
}

function groupApiRows(apiRows: ApiReportRow[]): HistoryGroup[] {
  // Une génération = un instantané immuable, groupé par generated_at.
  const byGeneration = new Map<string, ApiReportRow[]>();
  for (const r of apiRows) {
    const arr = byGeneration.get(r.generated_at);
    if (arr) arr.push(r);
    else byGeneration.set(r.generated_at, [r]);
  }
  const groups = Array.from(byGeneration.entries()).map(([generatedAt, rows]) =>
    groupFrom(
      rows.map((r) => ({ name: r.shop, accountKey: r.shop, entries: r.entries, drinks: r.drinks })),
      rows[0]!.period_start,
      rows[0]!.period_end,
      generatedAt,
    ),
  );
  // Newest generation first.
  return groups.sort((a, b) => b.generatedAt.localeCompare(a.generatedAt));
}

interface Props {
  open: boolean;
  onClose: () => void;
  /** Rows for the dashboard's current selection & range. */
  currentRows: EntriesDrinksRow[];
  /** Dashboard-selected range bounds (ISO yyyy-mm-dd). */
  periodStart: string;
  periodEnd: string;
  /** Sync + refetch + persist; resolves when fresh rows are saved. */
  onGenerate: () => Promise<void>;
}

export function EntriesDrinksModal({ open, onClose, currentRows, periodStart, periodEnd, onGenerate }: Props) {
  const [view, setView] = React.useState<"history" | "detail">("history");
  const [detail, setDetail] = React.useState<HistoryGroup | null>(null);
  const [history, setHistory] = React.useState<HistoryGroup[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [generating, setGenerating] = React.useState(false);
  const exportRef = React.useRef<HTMLDivElement>(null);

  // Ticket audit (owner feature): click a shop row in the detail view.
  const [audit, setAudit] = React.useState<{ shopName: string; accountKey: string; date: string } | null>(null);
  const [auditReceipts, setAuditReceipts] = React.useState<AuditedReceipt[]>([]);
  const [auditLoading, setAuditLoading] = React.useState(false);
  const [auditError, setAuditError] = React.useState<string | null>(null);
  const [onlySuspicious, setOnlySuspicious] = React.useState(false);
  const [expandedReceipts, setExpandedReceipts] = React.useState<Set<string>>(new Set());

  React.useEffect(() => {
    if (!audit) return;
    let cancelled = false;
    setAuditLoading(true);
    setAuditError(null);
    setOnlySuspicious(false);
    setAuditReceipts([]);
    setExpandedReceipts(new Set());
    fetch(`/api/loyverse/receipts-audit?account_key=${encodeURIComponent(audit.accountKey)}&date=${audit.date}`, { cache: "no-store" })
      .then((r) => r.json().then((j) => ({ ok: r.ok, j })))
      .then(({ ok, j }) => {
        if (cancelled) return;
        if (!ok) throw new Error((j as { error?: string }).error ?? "Audit failed");
        setAuditReceipts(((j as { receipts?: AuditedReceipt[] }).receipts ?? []) as AuditedReceipt[]);
      })
      .catch((e) => {
        if (!cancelled) setAuditError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => {
        if (!cancelled) setAuditLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [audit]);

  const loadHistory = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/loyverse/drinks-reports", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Fetch failed");
      setHistory(groupApiRows(json.reports as ApiReportRow[]));
    } catch {
      toast.error("Historique indisponible");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    if (open) {
      setView("history");
      setDetail(null);
      setAudit(null);
      void loadHistory();
    }
  }, [open, loadHistory]);

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      await onGenerate();
      await loadHistory();
      setDetail(groupFrom(currentRows, periodStart, periodEnd, new Date().toISOString()));
      setView("detail");
    } catch {
      // Le dashboard affiche déjà l'erreur de sync inline.
      toast.error("Génération échouée");
    } finally {
      setGenerating(false);
    }
  };

  function exportSlug(): string {
    if (!detail) return "capybara-entrees-drinks";
    const t = new Date(detail.generatedAt);
    const hhmm = `${String(t.getHours()).padStart(2, "0")}${String(t.getMinutes()).padStart(2, "0")}`;
    return `capybara-entrees-drinks-${detail.periodEnd}-${hhmm}`;
  }

  async function exportJpeg() {
    const node = exportRef.current;
    if (!node || !detail) return;
    try {
      const { toJpeg } = await import("html-to-image");
      const dataUrl = await toJpeg(node, { quality: 0.92, pixelRatio: 2, backgroundColor: "#ffffff" });
      const a = document.createElement("a");
      a.download = `${exportSlug()}.jpg`;
      a.href = dataUrl;
      a.click();
      toast.success("Image téléchargée");
    } catch {
      toast.error("Export image échoué");
    }
  }

  async function exportPdf() {
    if (!detail) return;
    try {
      const { renderToStaticMarkup } = await import("react-dom/server");
      const markup = renderToStaticMarkup(
        <EntriesDrinksExportCard
          title={detail.label}
          rows={detail.rows}
          footer={`Généré le ${new Date(detail.generatedAt).toLocaleString("en-GB")} · Source : Loyverse`}
        />,
      );
      const doc =
        `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${exportSlug()}</title>` +
        `<style>@page{size:A4 landscape;margin:12mm}html,body{margin:0;padding:0;background:#fff}</style>` +
        `</head><body>${markup}</body></html>`;
      const iframe = document.createElement("iframe");
      iframe.style.position = "fixed";
      iframe.style.width = "0";
      iframe.style.height = "0";
      iframe.style.border = "0";
      iframe.setAttribute("aria-hidden", "true");
      document.body.appendChild(iframe);
      const idoc = iframe.contentDocument;
      if (!idoc) {
        iframe.remove();
        return;
      }
      idoc.open();
      idoc.write(doc);
      idoc.close();
      const win = iframe.contentWindow;
      if (win) win.onafterprint = () => iframe.remove();
      setTimeout(() => iframe.remove(), 120000); // safety net
      setTimeout(() => {
        win?.focus();
        win?.print();
      }, 300);
    } catch {
      toast.error("Export PDF échoué");
    }
  }

  const trendData = React.useMemo(() => {
    const asc = [...history].sort((a, b) => a.generatedAt.localeCompare(b.generatedAt));
    // Plusieurs générations le même jour : afficher l'heure pour les distinguer.
    const perDay = new Map<string, number>();
    for (const g of asc) {
      const day = g.generatedAt.slice(0, 10);
      perDay.set(day, (perDay.get(day) ?? 0) + 1);
    }
    return asc.map((g) => {
      const d = new Date(g.generatedAt);
      const day = g.generatedAt.slice(0, 10);
      const many = (perDay.get(day) ?? 0) > 1;
      return {
        label: many
          ? d.toLocaleDateString("en-GB", { day: "numeric", month: "short" }) + " " + generationTimeLabel(g.generatedAt)
          : d.toLocaleDateString("en-GB", { day: "numeric", month: "short" }),
        pct: g.totalEntries > 0 ? Math.round((g.totalDrinks / g.totalEntries) * 100) : 0,
      };
    });
  }, [history]);

  const footer =
    view === "detail" && detail ? (
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" onClick={() => { setView("history"); setDetail(null); }}>
          <ArrowLeftIcon className="size-4" />
          Historique
        </Button>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => void exportJpeg()}>
            <ImageDownIcon className="size-4" />
            Image
          </Button>
          <Button onClick={() => void exportPdf()}>
            <FileTextIcon className="size-4" />
            PDF
          </Button>
        </div>
      </div>
    ) : undefined;

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title={view === "detail" && detail ? detail.label : "Entrées & Drinks"}
        width={640}
        footer={footer}
      >
        {view === "history" ? (
          <div className="flex flex-col gap-5">
            <Button onClick={() => void handleGenerate()} disabled={generating}>
              {generating ? <Loader2Icon className="size-4 animate-spin" /> : <HistoryIcon className="size-4" />}
              {generating ? "Génération…" : "Générer un rapport"}
            </Button>

            {trendData.length > 0 && (
              <div>
                <p className="mb-1 text-[10px] font-medium uppercase tracking-wide text-[var(--fg-4)]">
                  Progression — prise de boisson
                </p>
                <div className="h-[140px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={trendData} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--line-2)" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 10, fill: "var(--fg-4)" }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 10, fill: "var(--fg-4)" }} axisLine={false} tickLine={false} />
                      <Tooltip
                        cursor={{ fill: "var(--line-2)" }}
                        content={({ active, payload }) => {
                          if (!active || !payload?.[0]) return null;
                          const p = payload[0].payload as { label: string; pct: number };
                          return (
                            <div className="rounded-md border border-[var(--line)] bg-[var(--surface)] px-3 py-2 shadow-md">
                              <div className="text-xs font-medium text-[var(--fg)]">{p.label}</div>
                              <div className="font-mono text-xs tabular-nums text-[var(--bronze)]">{p.pct}%</div>
                            </div>
                          );
                        }}
                      />
                      <ReferenceLine y={100} stroke="var(--line)" strokeDasharray="4 4" />
                      <Bar dataKey="pct" fill="var(--bronze)" radius={[4, 4, 0, 0]} maxBarSize={28} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            {loading ? (
              <div className="flex justify-center py-8">
                <Loader2Icon className="size-5 animate-spin text-[var(--fg-4)]" />
              </div>
            ) : history.length === 0 ? (
              <p className="py-6 text-center text-sm text-[var(--fg-4)]">Aucun historique — générez le premier instantané.</p>
            ) : (
              <div>
                {history.map((g) => (
                  <button
                    key={g.generatedAt}
                    type="button"
                    onClick={() => {
                      setDetail(g);
                      setView("detail");
                    }}
                    className="grid w-full grid-cols-[1fr_76px_76px_72px] items-center gap-x-5 border-b border-[var(--line)] py-3 text-left transition-colors first:pt-0 hover:bg-[var(--row-hover)]"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] font-semibold text-[var(--fg)]">{g.label}</span>
                      <span className="block text-[10px] text-[var(--fg-4)]">
                        {g.rows.length} shop{g.rows.length > 1 ? "s" : ""}
                      </span>
                    </span>
                    <span className="text-right">
                      <span className="block text-[10px] font-medium uppercase tracking-wide text-[var(--fg-4)]">Entrées</span>
                      <span className="mono block text-[15px] font-bold tabular-nums leading-tight text-[var(--fg)]">
                        {g.totalEntries.toLocaleString("en-US")}
                      </span>
                    </span>
                    <span className="text-right">
                      <span className="block text-[10px] font-medium uppercase tracking-wide text-[var(--fg-4)]">Drinks</span>
                      <span className="mono block text-[15px] font-bold tabular-nums leading-tight text-[var(--bronze)]">
                        {g.totalDrinks.toLocaleString("en-US")}
                      </span>
                    </span>
                    <span className="text-right text-[11px] tabular-nums text-[var(--fg-4)]">
                      {drinksPct(g.totalDrinks, g.totalEntries)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : detail ? (
          <div>
            {detail.rows.map((r) => (
              <button
                key={r.name}
                type="button"
                onClick={() => setAudit({ shopName: r.name, accountKey: r.accountKey ?? r.name.toLowerCase(), date: detail.periodEnd })}
                className="grid w-full grid-cols-[1fr_76px_76px_72px] items-center gap-x-5 border-b border-[var(--line)] py-3 text-left transition-colors hover:bg-[var(--row-hover)]"
              >
                <span className="truncate text-[13px] font-semibold text-[var(--fg)]" style={{ textTransform: "capitalize" }}>
                  {r.name}
                </span>
                <span className="text-right">
                  <span className="block text-[10px] font-medium uppercase tracking-wide text-[var(--fg-4)]">Entrées</span>
                  <span className="mono block text-[17px] font-bold tabular-nums leading-tight text-[var(--fg)]">
                    {r.entries.toLocaleString("en-US")}
                  </span>
                </span>
                <span className="text-right">
                  <span className="block text-[10px] font-medium uppercase tracking-wide text-[var(--fg-4)]">Drinks</span>
                  <span className="mono block text-[17px] font-bold tabular-nums leading-tight text-[var(--bronze)]">
                    {r.drinks.toLocaleString("en-US")}
                  </span>
                </span>
                <span className="text-right text-[11px] tabular-nums text-[var(--fg-4)]">
                  {drinksPct(r.drinks, r.entries)}
                </span>
              </button>
            ))}
            <div className="grid grid-cols-[1fr_76px_76px_72px] items-center gap-x-5 py-3">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--fg-3)]">Total</span>
              <span className="mono text-right text-[17px] font-bold tabular-nums text-[var(--fg)]">
                {detail.totalEntries.toLocaleString("en-US")}
              </span>
              <span className="mono text-right text-[17px] font-bold tabular-nums text-[var(--bronze)]">
                {detail.totalDrinks.toLocaleString("en-US")}
              </span>
              <span className="text-right text-[11px] tabular-nums text-[var(--fg-4)]">
                {drinksPct(detail.totalDrinks, detail.totalEntries)}
              </span>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Ticket audit drawer — click a shop row in the detail view. */}
      <Drawer
        open={audit !== null}
        onClose={() => setAudit(null)}
        title={audit ? audit.shopName : undefined}
        description={audit ? `Tickets du ${formatPeriodLabel(audit.date, audit.date)}` : undefined}
        width={520}
        footer={
          auditLoading ? undefined : (
            <div className="flex items-center justify-between gap-3">
              <span className="text-[11px] tabular-nums text-[var(--fg-4)]">
                {(() => {
                  // Contrôle prix (nouveaux tickets FULL/DISCOUNT) : un ticket
                  // est erroné si boissons ≠ prix DISCOUNT ou sans-boisson ≠
                  // prix FULL PRICE. L'ancienne règle "drinks < entries" marquait
                  // à tort les groupes FULL PRICE sans boisson.
                  const suspiciousCount = auditReceipts.filter((r) => r.type === "SALE" && r.entries > 0 && !r.option_ok).length;
                  return `${auditReceipts.length} ticket${auditReceipts.length > 1 ? "s" : ""}${suspiciousCount > 0 ? ` · ${suspiciousCount} erroné${suspiciousCount > 1 ? "s" : ""}` : ""}`;
                })()}
              </span>
              <PillButton active={onlySuspicious} onClick={() => setOnlySuspicious((v) => !v)}>
                Erronés uniquement
              </PillButton>
            </div>
          )
        }
      >
        {auditLoading ? (
          <div className="flex justify-center py-10">
            <Loader2Icon className="size-5 animate-spin text-[var(--fg-4)]" />
          </div>
        ) : auditError ? (
          <p className="py-6 text-center text-sm text-[var(--bad)]">{auditError}</p>
        ) : auditReceipts.length === 0 ? (
          <p className="py-6 text-center text-sm text-[var(--fg-4)]">Aucun ticket ce jour-là.</p>
        ) : (
          <div className="flex flex-col gap-1.5">
            {(onlySuspicious ? auditReceipts.filter((r) => r.type === "SALE" && r.entries > 0 && !r.option_ok) : auditReceipts).map((r) => {
              const open = expandedReceipts.has(r.receipt_number);
              const flagged = r.type === "SALE" && r.entries > 0 && !r.option_ok;
              return (
                <div
                  key={r.receipt_number}
                  className={`overflow-hidden rounded-[var(--r-sm)] border ${
                    flagged
                      ? "border-[var(--bad-soft)] bg-[var(--bad-soft)]"
                      : "border-[var(--line)]"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedReceipts((prev) => {
                        const next = new Set(prev);
                        if (next.has(r.receipt_number)) next.delete(r.receipt_number);
                        else next.add(r.receipt_number);
                        return next;
                      })
                    }
                    className="flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-[var(--row-hover)]"
                  >
                    <ChevronDownIcon
                      className={`size-3.5 shrink-0 text-[var(--fg-4)] transition-transform ${open ? "rotate-180" : ""}`}
                    />
                    <span className="mono w-[44px] shrink-0 text-[12px] tabular-nums text-[var(--fg-2)]">{r.time}</span>
                    {flagged && <AlertTriangleIcon className="size-3.5 shrink-0 text-[var(--bad)]" />}
                    <span className="mono min-w-0 flex-1 truncate text-[11px] text-[var(--fg-4)]">{r.receipt_number}</span>
                    {r.type !== "SALE" && (
                      <span className="shrink-0 rounded-full bg-[var(--line-2)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--fg-3)]">
                        {r.type === "REFUND" ? "Remb." : "Annulé"}
                      </span>
                    )}
                    <span className="mono shrink-0 text-[12px] tabular-nums text-[var(--fg-2)]">
                      E {r.entries} · D {r.drinks}
                    </span>
                    <span className="mono w-[64px] shrink-0 text-right text-[11px] tabular-nums text-[var(--fg-4)]">
                      {fmtTHBShort(r.total)}
                    </span>
                  </button>
                  {open && (
                    <div className="flex flex-col gap-1 border-t border-[var(--line)] bg-[var(--surface)] px-3 py-2">
                      {r.lines.map((l, i) => (
                        <div key={`${r.receipt_number}-${i}`} className="flex items-center gap-2 text-[11px]">
                          <span className="min-w-0 flex-1 truncate text-[var(--fg-2)]">{l.item_name}</span>
                          <span
                            className="shrink-0 text-[10px] font-medium uppercase tracking-wide"
                            style={{ color: bucketColor(l.bucket) }}
                          >
                            {bucketLabel(l.bucket)}
                            {l.exempt ? " · exempté" : ""}
                          </span>
                          <span className="mono w-[36px] shrink-0 text-right tabular-nums text-[var(--fg-3)]">
                            ×{l.quantity}
                          </span>
                          <span className="mono w-[64px] shrink-0 text-right tabular-nums text-[var(--fg-2)]">
                            {fmtTHBShort(l.total)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Drawer>

      {/* Off-screen formatted layout for the JPEG raster (never visible). */}
      {detail && (
        <div aria-hidden style={{ position: "fixed", left: -12000, top: 0 }}>
          <div ref={exportRef}>
            <EntriesDrinksExportCard
              title={detail.label}
              rows={detail.rows}
              footer={`Généré le ${new Date(detail.generatedAt).toLocaleString("en-GB")} · Source : Loyverse`}
            />
          </div>
        </div>
      )}
    </>
  );
}
