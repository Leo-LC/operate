"use client";

import * as React from "react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { ImageDownIcon, FileTextIcon } from "lucide-react";
import { toast } from "sonner";
import { EntriesDrinksExportCard, type EntriesDrinksRow } from "./EntriesDrinksExportCard";

interface Props {
  open: boolean;
  onClose: () => void;
  rows: EntriesDrinksRow[];
  /** e.g. "28 Nov 2026" or "1 – 7 Nov 2026" */
  periodLabel: string;
  fileSlug: string;
}

function ratio(drinks: number, entries: number): string {
  if (!Number.isFinite(drinks) || !Number.isFinite(entries) || entries <= 0) return "—";
  return (drinks / entries).toFixed(2);
}

export function EntriesDrinksModal({ open, onClose, rows, periodLabel, fileSlug }: Props) {
  const exportRef = React.useRef<HTMLDivElement>(null);
  const totalEntries = rows.reduce((s, r) => s + r.entries, 0);
  const totalDrinks = rows.reduce((s, r) => s + r.drinks, 0);

  const exportProps = React.useMemo(
    () => ({
      title: periodLabel,
      rows,
      footer: `Généré le ${new Date().toLocaleDateString("en-GB")} · Source : Loyverse`,
    }),
    [periodLabel, rows],
  );

  async function exportJpeg() {
    const node = exportRef.current;
    if (!node) return;
    try {
      const { toJpeg } = await import("html-to-image");
      const dataUrl = await toJpeg(node, { quality: 0.92, pixelRatio: 2, backgroundColor: "#ffffff" });
      const a = document.createElement("a");
      a.download = `${fileSlug}.jpg`;
      a.href = dataUrl;
      a.click();
      toast.success("Image téléchargée");
    } catch {
      toast.error("Export image échoué");
    }
  }

  async function exportPdf() {
    try {
      const { renderToStaticMarkup } = await import("react-dom/server");
      const markup = renderToStaticMarkup(<EntriesDrinksExportCard {...exportProps} />);
      const doc =
        `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${fileSlug}</title>` +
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

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title="Entrées & Drinks"
        description={periodLabel}
        width={620}
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button variant="outline" onClick={() => void exportJpeg()}>
              <ImageDownIcon className="size-4" />
              Image
            </Button>
            <Button onClick={() => void exportPdf()}>
              <FileTextIcon className="size-4" />
              PDF
            </Button>
          </div>
        }
      >
        {rows.length === 0 ? (
          <p className="py-6 text-center text-sm text-[var(--fg-4)]">Aucune donnée sur la période.</p>
        ) : (
          <div>
            {rows.map((r) => (
              <div
                key={r.name}
                className="grid grid-cols-[1fr_76px_76px_72px] items-center gap-x-5 border-b border-[var(--line)] py-3"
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
                <span className="text-right text-[11px] tabular-nums text-[var(--fg-4)]">{ratio(r.drinks, r.entries)} d/é</span>
              </div>
            ))}
            <div className="grid grid-cols-[1fr_76px_76px_72px] items-center gap-x-5 py-3">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--fg-3)]">Total</span>
              <span className="mono text-right text-[17px] font-bold tabular-nums text-[var(--fg)]">
                {totalEntries.toLocaleString("en-US")}
              </span>
              <span className="mono text-right text-[17px] font-bold tabular-nums text-[var(--bronze)]">
                {totalDrinks.toLocaleString("en-US")}
              </span>
              <span className="text-right text-[11px] tabular-nums text-[var(--fg-4)]">{ratio(totalDrinks, totalEntries)} d/é</span>
            </div>
          </div>
        )}
      </Modal>

      {/* Off-screen formatted layout for the JPEG raster (never visible). */}
      <div aria-hidden style={{ position: "fixed", left: -12000, top: 0 }}>
        <div ref={exportRef}>
          <EntriesDrinksExportCard {...exportProps} />
        </div>
      </div>
    </>
  );
}
