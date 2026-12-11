"use client";
import { Button } from "@/components/ui/button";
import { ArrowUpDownIcon, CopyIcon, ShuffleIcon } from "lucide-react";
import type { ReviewWithLocation } from "@/types/review";

const LIMIT_OPTIONS = [10, 25, 50, 100] as const;

interface ReviewsControlsBarProps {
  sortOrder: "desc" | "asc";
  onSortToggle: () => void;
  displayLimit: number | null;
  onLimitChange: (limit: number | null) => void;
  allRatingsMode: boolean;
  singleRatingMode: boolean;
  bulkSending: boolean;
  /** Re-roll every template draft in view (action rail). */
  onShuffleAll: () => void;
  /** Copy every displayed review in the paste-ready format (optional). */
  onCopyAll?: () => void;
  /** Reviews included in the copy-all action (0 hides the button). */
  copyAllCount?: number;
  fiveAllowBulk: boolean;
  fourAllowBulk: boolean;
  activeRatings: Set<string>;
  fiveInDisplay: ReviewWithLocation[];
  fourInDisplay: ReviewWithLocation[];
  attentionWithRepliesInDisplay: ReviewWithLocation[];
  fiveDisplayed: ReviewWithLocation[];
  fourDisplayed: ReviewWithLocation[];
  onBulkConfirm: (list: ReviewWithLocation[], label: string) => void;
}

/**
 * Vertical action rail sitting to the right of the review list (desktop):
 * sort → shuffle templates → copy → display limit, then the bulk send
 * buttons. Every control acts on the reviews currently displayed, so they
 * all live together. On phones the rail flows back to a horizontal,
 * wrapping row above the list (see .revs-actions in reviews.css).
 */
export function ReviewsControlsBar({
  sortOrder,
  onSortToggle,
  displayLimit,
  onLimitChange,
  allRatingsMode,
  singleRatingMode,
  bulkSending,
  fiveAllowBulk,
  fourAllowBulk,
  activeRatings,
  fiveInDisplay,
  fourInDisplay,
  attentionWithRepliesInDisplay,
  fiveDisplayed,
  fourDisplayed,
  onBulkConfirm,
  onShuffleAll,
  onCopyAll,
  copyAllCount = 0,
}: ReviewsControlsBarProps) {
  return (
    <aside className="revs-actions" aria-label="Review list actions">
      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={onSortToggle}
      >
        <ArrowUpDownIcon className="size-4" />
        <span style={{ fontSize: 12 }}>
          {sortOrder === "desc" ? "Newest first" : "Oldest first"}
        </span>
      </Button>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={onShuffleAll}
        disabled={bulkSending}
        aria-label="Replace every template draft in view with a random template"
      >
        <ShuffleIcon className="size-4" />
        <span style={{ fontSize: 12 }}>Shuffle templates</span>
      </Button>
      {onCopyAll && copyAllCount > 0 && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={onCopyAll}
          aria-label="Copy every displayed review in the paste-ready format"
        >
          <CopyIcon className="size-4" />
          <span style={{ fontSize: 12 }}>
            Copy all ({copyAllCount.toLocaleString()})
          </span>
        </Button>
      )}
      <label className="revs-limit-field">
        <span className="revs-limit-label">Show</span>
        <select
          className="revs-limit"
          value={displayLimit == null ? "all" : String(displayLimit)}
          onChange={(e) => {
            const value = e.target.value;
            onLimitChange(value === "all" ? null : Number(value));
          }}
          aria-label="Select review display limit"
        >
          {LIMIT_OPTIONS.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
          <option value="all">All</option>
        </select>
      </label>

      <div className="revs-actions-sep" role="presentation" />

      {allRatingsMode && (
        <>
          {fiveInDisplay.length > 0 && fiveAllowBulk && (
            <Button
              onClick={() => onBulkConfirm(fiveInDisplay, "5★")}
              disabled={bulkSending}
              size="sm"
              style={{ background: "var(--good-soft)", color: "var(--good)", borderColor: "var(--good)" }}
            >
              Send all {fiveInDisplay.length} (5★)
            </Button>
          )}
          {fourInDisplay.length > 0 && fourAllowBulk && (
            <Button
              onClick={() => onBulkConfirm(fourInDisplay, "4★")}
              disabled={bulkSending}
              size="sm"
              style={{ background: "var(--warn-soft)", color: "var(--warn)", borderColor: "var(--warn)" }}
            >
              Send all {fourInDisplay.length} (4★)
            </Button>
          )}
          <Button
            onClick={() => onBulkConfirm(attentionWithRepliesInDisplay, "1–3★")}
            disabled={bulkSending || attentionWithRepliesInDisplay.length === 0}
            size="sm"
            style={{ background: "var(--bad-soft)", color: "var(--bad)", borderColor: "var(--bad)" }}
          >
            Send all {attentionWithRepliesInDisplay.length} (1–3★)
          </Button>
        </>
      )}

      {singleRatingMode && activeRatings.has("five") && fiveDisplayed.length > 0 && fiveAllowBulk && (
        <Button
          onClick={() => onBulkConfirm(fiveDisplayed, "5★")}
          disabled={bulkSending}
          size="sm"
          style={{ background: "var(--good-soft)", color: "var(--good)", borderColor: "var(--good)" }}
        >
          Send all {fiveDisplayed.length} replies
        </Button>
      )}
      {singleRatingMode && activeRatings.has("four") && fourDisplayed.length > 0 && fourAllowBulk && (
        <Button
          onClick={() => onBulkConfirm(fourDisplayed, "4★")}
          disabled={bulkSending}
          size="sm"
          style={{ background: "var(--warn-soft)", color: "var(--warn)", borderColor: "var(--warn)" }}
        >
          Send all {fourDisplayed.length} replies
        </Button>
      )}
      {singleRatingMode &&
        (activeRatings.has("one") || activeRatings.has("two") || activeRatings.has("three")) && (
          <Button
            onClick={() => onBulkConfirm(attentionWithRepliesInDisplay, "1–3★")}
            disabled={bulkSending || attentionWithRepliesInDisplay.length === 0}
            size="sm"
            style={{ background: "var(--bad-soft)", color: "var(--bad)", borderColor: "var(--bad)" }}
          >
            Send all {attentionWithRepliesInDisplay.length} replies
          </Button>
        )}
    </aside>
  );
}
