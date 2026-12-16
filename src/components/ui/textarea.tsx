import * as React from "react"

import { cn } from "@/lib/utils"

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "flex field-sizing-content min-h-16 w-full rounded-(--r-sm) border border-(--line) bg-(--surface) px-2.5 py-2 text-[13px] transition-colors outline-none placeholder:text-(--fg-4) focus-visible:border-(--accent) focus-visible:ring-2 focus-visible:ring-(--focus-ring) disabled:cursor-not-allowed disabled:bg-(--surface-2) disabled:opacity-50 aria-invalid:border-(--bad) aria-invalid:ring-2 aria-invalid:ring-(--bad)/20",
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
