import * as React from "react"

import { cn } from "@/lib/utils"
import { normalizeShopColor, shopColorKeyForOption, shopColorStyle } from "@/lib/shop-colors"

/**
 * `shopName` — resolves the shop pigment from a display name (or slug): any
 * card that represents one shop takes its soft top-edge light for free.
 * `shopColor` (a preset key from src/lib/shop-colors.ts) overrides it
 * explicitly; both absent keeps the card neutral.
 */
function Card({
  className,
  flush = false,
  shopColor,
  shopName,
  style,
  ...props
}: React.ComponentProps<"div"> & { flush?: boolean; shopColor?: string | null; shopName?: string | null }) {
  const colorKey = normalizeShopColor(shopColor)
    ?? (shopName ? shopColorKeyForOption(shopName) : null);
  return (
    <div
      data-slot="card"
      className={cn(
        "flex flex-col overflow-hidden text-sm",
        "bg-(--card-bg) text-(--fg)",
        "border border-(--line)",
        "rounded-(--r-lg)",
        !flush && "p-4",
        colorKey && "shop-card",
        className
      )}
      style={{ ...shopColorStyle(colorKey), ...style }}
      {...props}
    />
  )
}

function CardHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-header"
      className={cn("flex flex-col gap-1 pb-3", className)}
      {...props}
    />
  )
}

function CardTitle({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-title"
      className={cn("text-[13px] font-medium leading-snug text-(--fg)", className)}
      {...props}
    />
  )
}

function CardDescription({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-description"
      className={cn("text-[12px] text-(--fg-3)", className)}
      {...props}
    />
  )
}

function CardAction({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-action"
      className={cn("ml-auto", className)}
      {...props}
    />
  )
}

function CardContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-content"
      className={cn("", className)}
      {...props}
    />
  )
}

function CardFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-footer"
      className={cn(
        "flex items-center border-t border-(--line) p-3 bg-(--surface-2)",
        className
      )}
      {...props}
    />
  )
}

export {
  Card,
  CardHeader,
  CardFooter,
  CardTitle,
  CardAction,
  CardDescription,
  CardContent,
}
