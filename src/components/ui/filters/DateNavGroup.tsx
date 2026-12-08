"use client";

import { Button } from "@/components/ui/button";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Prev/next day arrows flanking a date control, on one line:
 * `[◀] [date picker] [▶]`.
 *
 * Shared by the Sales module (range picker — arrows shift the whole range
 * by one day) and the Shifts tab (single-day picker), so both surfaces
 * expose the same day-by-day navigation.
 */
export function DateNavGroup({
  onPrev,
  onNext,
  prevDisabled,
  nextDisabled,
  prevLabel = "Jour précédent",
  nextLabel = "Jour suivant",
  className,
  children,
}: {
  onPrev: () => void;
  onNext: () => void;
  prevDisabled?: boolean;
  nextDisabled?: boolean;
  prevLabel?: string;
  nextLabel?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <Button
        variant="secondary"
        size="sm"
        onClick={onPrev}
        disabled={prevDisabled}
        className="px-2"
        aria-label={prevLabel}
      >
        <ChevronLeftIcon className="size-4" />
      </Button>
      {children}
      <Button
        variant="secondary"
        size="sm"
        onClick={onNext}
        disabled={nextDisabled}
        className="px-2"
        aria-label={nextLabel}
      >
        <ChevronRightIcon className="size-4" />
      </Button>
    </div>
  );
}
