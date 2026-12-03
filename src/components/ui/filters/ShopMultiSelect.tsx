"use client";

import { PillButton } from "@/components/ui/pill-button";
import { cn } from "@/lib/utils";
import { shopColorKeyForOption, shopColorStyle } from "@/lib/shop-colors";
import { toggleShopMulti } from "./dates";
import type { ShopOption } from "./types";

/** Label whose pill box never changes weight: an invisible semibold twin
 *  (aria-hidden) sizes the pill in BOTH states, the visible twin is laid
 *  out absolutely over it. Toggling a pill's semibold selected state
 *  therefore never shifts its neighbours' layout. */
function StableLabel({ text, bold }: { text: string; bold?: boolean }) {
  return (
    <span className="relative inline-flex justify-center">
      <span aria-hidden className="invisible font-semibold">
        {text}
      </span>
      <span className={cn("absolute inset-0 flex items-center justify-center", bold && "font-semibold")}>
        {text}
      </span>
    </span>
  );
}

export function ShopMultiSelect({
  options,
  selected,
  onChange,
  allLabel = "All shops",
  getLabel,
  className,
  pillClassName,
}: {
  options: ShopOption[];
  /** `[]` = all shops (unified semantics). */
  selected: string[];
  onChange: (ids: string[]) => void;
  allLabel?: string;
  getLabel?: (option: ShopOption) => string;
  /** Optional class for the wrapping row (default layout unchanged). */
  className?: string;
  /** Optional class applied to every pill (default styling unchanged). */
  pillClassName?: string;
}) {
  const label = (o: ShopOption) => (getLabel ? getLabel(o) : o.name);
  return (
    <div className={cn("flex flex-wrap gap-2", className)}>
      <PillButton className={pillClassName} active={selected.length === 0} onClick={() => onChange([])}>
        <StableLabel text={allLabel} bold={selected.length === 0} />
      </PillButton>
      {options.map((o) => {
        const colorKey = shopColorKeyForOption(o.name, o.id, o.color);
        return (
          <PillButton
            key={o.id}
            className={cn(pillClassName, colorKey && "shop-pill gap-1.5")}
            style={shopColorStyle(colorKey) ?? undefined}
            active={selected.includes(o.id)}
            onClick={() => onChange(toggleShopMulti(selected, o.id))}
          >
            {colorKey && <span className="shop-dot" aria-hidden="true" />}
            <StableLabel text={label(o)} bold={selected.includes(o.id)} />
          </PillButton>
        );
      })}
    </div>
  );
}
