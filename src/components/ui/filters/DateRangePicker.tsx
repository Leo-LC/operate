"use client";

import { addDays, endOfMonth, startOfMonth, subMonths } from "date-fns";
import { fr } from "date-fns/locale";
import { DatePicker, type DateRange } from "@/components/ui/date-picker";
import type { DatePickerPreset } from "@/components/ui/date-picker-core";
import { parseDay, toDay } from "./dates";
import type { DateRangeValue } from "./types";

export type { DateRangeValue };

/**
 * DateRangePicker — Operate's shared range picker, now on the Fluid
 * Functionalism DatePicker (Base UI popover + fluid hover calendar).
 *
 * Click behavior (app convention): the FIRST click commits as a single day
 * (`{from, to}` both on that day, view updates immediately) and the picker
 * stays open; the next click extends the range and closes. Presets sit
 * beside the calendar. See date-picker-core's onCalendarSelect for the
 * first-click commit.
 *
 * The external API is unchanged: `value`/`onChange` speak `YYYY-MM-DD`
 * strings through DateRangeValue, so the 7 consumers (loyverse dashboard,
 * direction, reports, export) needed no changes.
 */

/**
 * Borne « all time » : assez loin en arrière pour couvrir toutes les données
 * réelles, et au format `YYYY-MM-DD` pour passer la validation des API
 * (`/^\d{4}-\d{2}-\d{2}$/`). Opt-in via la prop `allTime` — les modules qui
 * supposent une plage courte ne la proposent pas.
 */
export const ALL_TIME_FROM = "2000-01-01";

export function isAllTimeRange(value: DateRangeValue): boolean {
  return value.from === ALL_TIME_FROM;
}

function buildPresets(language: "en" | "fr", allTime: boolean, base: Date): DatePickerPreset[] {
  const labels = language === "fr"
    ? { all: "All time", today: "Aujourd’hui", yesterday: "Hier", mtd: "Mois en cours", sevenDays: "7 derniers jours", lastMonth: "Mois dernier" }
    : { all: "All time", today: "Today", yesterday: "Yesterday", mtd: "MTD", sevenDays: "Last 7 days", lastMonth: "Last month" };
  const day = (v: string) => parseDay(v) as Date;
  const out: DatePickerPreset[] = [
    { label: labels.today, range: { from: day(toDay(base)), to: day(toDay(base)) } },
    { label: labels.yesterday, range: { from: day(toDay(addDays(base, -1))), to: day(toDay(addDays(base, -1))) } },
    { label: labels.sevenDays, range: { from: day(toDay(addDays(base, -6))), to: day(toDay(base)) } },
    { label: labels.mtd, range: { from: day(toDay(startOfMonth(base))), to: day(toDay(base)) } },
    { label: labels.lastMonth, range: { from: day(toDay(startOfMonth(subMonths(base, 1)))), to: day(toDay(endOfMonth(subMonths(base, 1)))) } },
  ];
  if (allTime) out.unshift({ label: labels.all, range: { from: day(ALL_TIME_FROM), to: day(toDay(base)) } });
  return out;
}

export function DateRangePicker({
  value,
  onChange,
  today,
  language = "en",
  allTime = false,
}: {
  value: DateRangeValue;
  onChange: (range: DateRangeValue) => void;
  today?: string;
  /** Kept for API compatibility; the Fluid popover aligns to its trigger. */
  align?: "start" | "end";
  language?: "en" | "fr";
  /** Ajoute un preset « All time » (borne `ALL_TIME_FROM`). */
  allTime?: boolean;
}) {
  const base = today ? (parseDay(today) ?? new Date()) : new Date();
  const locale = language === "fr" ? "fr-FR" : "en-US";

  const from = parseDay(value.from);
  const to = parseDay(value.to);
  const selected: DateRange | undefined = from && to ? { from, to } : undefined;

  return (
    <DatePicker
      mode="range"
      value={selected}
      onValueChange={(range) => {
        if (range?.from && range.to) {
          onChange({ from: toDay(range.from), to: toDay(range.to) });
        }
      }}
      presets={buildPresets(language, allTime, base)}
      numberOfMonths={2}
      clearable={false}
      locale={locale}
      calendarProps={{ weekStartsOn: 1, showOutsideDays: true, today: base, locale: language === "fr" ? fr : undefined, disabled: { after: base } }}
      aria-label={language === "fr" ? "Plage de dates" : "Date range"}
    />
  );
}
