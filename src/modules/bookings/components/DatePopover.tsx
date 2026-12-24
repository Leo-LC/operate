"use client";

import { useEffect, useRef, useState } from "react";
import { DayPicker } from "react-day-picker";
import "react-day-picker/style.css";
import { createPortal } from "react-dom";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";

interface Props {
  /** Currently anchored date (YYYY-MM-DD). */
  anchor: string;
  onPick: (date: string) => void;
  onClose: () => void;
}

function parseDay(value: string): Date | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : undefined;
}
function toDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * Direct month popover (V4): one click on the range button opens a single
 * month grid; clicking a day navigates and closes. No nested "Go to date".
 */
export function DatePopover({ anchor, onPick, onClose }: Props) {
  const triggerRef = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    setRect(triggerRef.current?.getBoundingClientRect() ?? null);
    function onDown(e: MouseEvent) {
      if (!triggerRef.current?.parentElement?.contains(e.target as Node)) onClose();
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const selected = parseDay(anchor);
  const anchorDate = selected ?? new Date();

  const panel =
    mounted && rect
      ? createPortal(
          <div
            className="nexus-dp"
            style={{
              position: "fixed",
              zIndex: 71,
              top: Math.min(rect.bottom + 6, window.innerHeight - 340),
              left: Math.max(8, Math.min(rect.left, window.innerWidth - 320 - 8)),
              borderRadius: "var(--r-lg)",
              border: "1px solid var(--line)",
              background: "var(--surface)",
              boxShadow: "var(--shadow-2)",
              padding: "var(--s-3)",
              width: 300,
            }}
          >
            <DayPicker
              mode="single"
              required={false}
              weekStartsOn={1}
              showOutsideDays
              month={anchorDate}
              selected={selected}
              onSelect={(d) => {
                if (d) onPick(toDay(d));
                onClose();
              }}
              classNames={{
                today: "rdp-today bk-today",
                selected: "rdp-selected bk-selected",
                day: "rdp-day bk-day",
              }}
              components={{
                Chevron: ({ orientation }) =>
                  orientation === "left" ? <ChevronLeftIcon size={14} /> : <ChevronRightIcon size={14} />,
              }}
            />
            <style>{`
              .bk-day { border-radius: var(--r-sm); }
              .bk-selected .bk-day, .bk-day.bk-selected { background: var(--accent) !important; color: #fff !important; }
              .bk-today { font-weight: 600; }
            `}</style>
          </div>,
          document.body,
        )
      : null;

  return (
    <div ref={triggerRef} style={{ position: "relative" }}>
      {panel}
    </div>
  );
}
