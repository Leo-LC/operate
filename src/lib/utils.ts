import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// The type-scale role utilities (see /docs/typography) are font sizes, but
// tailwind-merge can't know that for custom classes — by default anything
// text-<word> it doesn't recognize is treated as a text *color*, so
// cn("text-body", "text-muted-foreground") would silently drop the size.
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [
        // <generated:type-scale>
        "text-display",
        "text-title",
        "text-subtitle",
        "text-body",
        "text-caption",
        "text-micro",
        "text-site-display",
        "text-site-title",
        "text-site-subtitle",
        "text-site-body",
        "text-site-caption",
        "text-site-micro",
        // </generated:type-scale>
      ],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Human-readable message from any thrown value. Errors that are not `Error`
 * instances (e.g. Supabase PostgrestError: a plain { message, code, details }
 * object) used to fall through to String(err) → "[object Object]", which hid
 * the real cause from the UI. The message property is the first-class signal.
 */
export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "object" && err !== null) {
    const obj = err as Record<string, unknown>;
    if (typeof obj.message === "string" && obj.message.trim() !== "") return obj.message;
  }
  if (typeof err === "string" && err.trim() !== "") return err;
  return String(err);
}
