"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { trackVisit } from "@/lib/track-visit";

/** First path segment -> module_key tracked in module_visits. Null = not tracked. */
function moduleForPath(pathname: string): string | null {
  const seg = pathname.split("/").filter(Boolean)[0] ?? "";
  switch (seg) {
    case "direction":
      return "direction";
    case "loyverse":
    case "loyverse-export":
      return "loyverse";
    case "shift-sales":
    case "loyverse-preview":
      return "loyverse_preview";
    case "loyverse-sandbox":
      return "loyverse-sandbox";
    case "reports":
    case "finance":
      return "reports";
    case "challenges":
      return "challenges";
    case "reviews":
      return "reviews";
    case "customer-insights":
      return "customer-insights";
    case "employees":
    case "admin":
      return "admin";
    case "attendance":
      return "attendance";
    case "scheduling":
      return "schedules";
    case "payments":
      return "payments";
    case "accounting":
      return "accounting";
    case "treasury":
      return "treasury";
    case "documents":
      return "documents";
    case "animals":
      return "animals";
    case "directory":
    case "contacts":
      return "contacts";
    case "wiki":
      return "wiki";
    case "brand":
      return "brand";
    default:
      return null;
  }
}

/**
 * Second path segment -> optional page_key (sub-page granularity in
 * `page_visits`), e.g. `/admin/users` -> `users`. Modules whose pages are
 * client-side tabs (direction) send their own page_key from the component.
 */
function pageForPath(pathname: string): string | null {
  const segs = pathname.split("/").filter(Boolean);
  if (segs.length < 2) return null;
  const seg = segs[1].toLowerCase();
  return /^[a-z0-9][a-z0-9_-]{0,63}$/.test(seg) ? seg : null;
}

export function ModuleVisitTracker() {
  const pathname = usePathname();
  const lastSent = useRef<string | null>(null);

  useEffect(() => {
    const moduleKey = moduleForPath(pathname ?? "");
    if (!moduleKey || lastSent.current === `${moduleKey}:${pathname}`) return;
    lastSent.current = `${moduleKey}:${pathname}`;
    trackVisit(moduleKey, pageForPath(pathname ?? ""));
  }, [pathname]);

  return null;
}
