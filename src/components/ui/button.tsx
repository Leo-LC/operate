"use client"

import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center gap-1.5 border border-transparent bg-clip-padding text-[12.5px] font-medium whitespace-nowrap transition-all outline-none select-none focus-visible:ring-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-3.5",
  {
    variants: {
      variant: {
        primary:
          "bg-(--accent) text-white border-(--accent) hover:bg-(--accent-hover) active:bg-(--accent-active) focus-visible:ring-(--focus-ring)",
        default:
          "bg-(--accent) text-white border-(--accent) hover:bg-(--accent-hover) active:bg-(--accent-active) focus-visible:ring-(--focus-ring)",
        secondary:
          "bg-(--surface-raised) text-(--fg) border-(--line) hover:bg-(--row-hover) focus-visible:ring-(--focus-ring)",
        outline:
          "bg-(--surface-raised) text-(--fg) border-(--line) hover:bg-(--row-hover) focus-visible:ring-(--focus-ring)",
        ghost:
          "text-(--fg-3) hover:bg-(--row-hover) hover:text-(--fg) focus-visible:ring-(--focus-ring)",
        danger:
          "bg-(--bad) text-white border-(--bad) hover:bg-(--bad-hover) focus-visible:ring-(--bad)/30",
        destructive:
          "bg-(--bad) text-white border-(--bad) hover:bg-(--bad-hover) focus-visible:ring-(--bad)/30",
        quiet:
          "text-(--fg-3) hover:bg-(--row-hover) hover:text-(--fg-2) focus-visible:ring-(--focus-ring)",
        link: "text-(--accent) underline-offset-4 hover:underline p-0 h-auto",
      },
      size: {
        sm: "h-7 px-2.5 rounded-(--r-sm) text-[12px] [&_svg:not([class*='size-'])]:size-3.5",
        default: "h-8 px-3 rounded-(--r-sm)",
        md: "h-8 px-3 rounded-(--r-sm)",
        lg: "h-9 px-4 rounded-(--r-sm) text-[13px]",
        icon: "size-8 rounded-(--r-sm)",
        "icon-sm": "size-7 rounded-(--r-sm)",
        "icon-lg": "size-9 rounded-(--r-sm)",
        /* Fluid calendar nav arrows (registry: fluid-functionalism). */
        "icon-compact": "size-7 p-0 rounded-(--r-sm) [&_svg]:size-3.5",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
