import * as React from "react"
import { cn } from "@/lib/utils"

export type PillTone = "neutral" | "bronze" | "good" | "warn" | "bad" | "info" | "outline"
type PillSize = "sm" | "md"

const TONE_STYLES: Record<PillTone, string> = {
  neutral: "bg-(--surface-2) text-(--fg-3) border-(--line)",
  bronze:  "bg-(--accent-soft) text-(--accent) border border-(--line)",
  good:    "bg-(--good-soft) text-(--good) border border-(--good)/20",
  warn:    "bg-(--warn-soft) text-(--warn) border border-(--warn)/20",
  bad:     "bg-(--bad-soft) text-(--bad) border border-(--bad)/20",
  info:    "bg-(--info-soft) text-(--info) border border-(--info)/20",
  outline: "bg-transparent text-(--fg-3) border-(--line-strong)",
}

const DOT_COLORS: Record<PillTone, string> = {
  neutral: "bg-(--fg-4)",
  bronze:  "bg-(--accent)",
  good:    "bg-(--good)",
  warn:    "bg-(--warn)",
  bad:     "bg-(--bad)",
  info:    "bg-(--info)",
  outline: "bg-(--fg-4)",
}

interface PillProps extends React.ComponentProps<"span"> {
  tone?: PillTone
  size?: PillSize
  dot?: boolean
}

export function Pill({
  tone = "neutral",
  size = "md",
  dot = false,
  className,
  children,
  ...props
}: PillProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 border font-medium whitespace-nowrap",
        "rounded-(--r-pill)",
        size === "sm"
          ? "h-[18px] px-[6px] text-[11px]"
          : "h-[22px] px-[8px] text-[12px]",
        TONE_STYLES[tone],
        className,
      )}
      {...props}
    >
      {dot && (
        <span
          className={cn(
            "rounded-full shrink-0",
            size === "sm" ? "size-1" : "size-1.5",
            DOT_COLORS[tone],
          )}
        />
      )}
      {children}
    </span>
  )
}
