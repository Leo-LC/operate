import * as React from "react"
import { cn } from "@/lib/utils"

interface PillButtonProps extends React.ComponentProps<"button"> {
  active?: boolean
}

/**
 * Filter chip — the rectangular counterpart of a status badge (Pill).
 * Selected state is a quiet accent-soft surface with an accent border,
 * never a heavy solid accent fill.
 */
export function PillButton({ active = false, type = "button", className, ...props }: PillButtonProps) {
  return (
    <button
      type={type}
      aria-pressed={active}
      className={cn(
        "inline-flex h-7 shrink-0 cursor-pointer items-center justify-center whitespace-nowrap",
        "rounded-(--ui-radius-sm) px-2.5 text-[12.5px] transition-colors outline-none",
        "focus-visible:ring-2 focus-visible:ring-(--focus-ring)",
        active
          ? "border border-(--ui-accent) bg-(--ui-accent-soft) font-semibold text-(--ui-accent-text)"
          : "border border-(--ui-line-strong) bg-(--ui-panel) text-(--ui-fg-2) hover:border-(--ui-control-line) hover:text-(--ui-fg-1)",
        className,
      )}
      {...props}
    />
  )
}
