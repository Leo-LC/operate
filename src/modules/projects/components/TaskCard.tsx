"use client";

import * as React from "react";
import { CheckSquareIcon, MoreVerticalIcon } from "lucide-react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import type { ProjectStatus, ProjectTask } from "../types";
import { STATUS_LABELS } from "../types";
import styles from "../projects.module.css";
import type { CardFacts } from "../lib/board";

function ScopeTags({ task, locationName }: { task: ProjectTask; locationName: (id: string) => string | undefined }) {
  if (task.isCrossShop) {
    return <span className={styles["proj-tag"]} data-kind="cross">Cross-shop</span>;
  }
  if (task.locationIds.length === 0) return null;
  const names = task.locationIds.map(locationName).filter(Boolean);
  if (names.length === 1) return <span className={styles["proj-tag"]}>{names[0]}</span>;
  return (
    <span className={styles["proj-tag"]} title={names.join(", ")}>
      {names[0]} +{names.length - 1}
    </span>
  );
}

export interface TaskCardProps {
  task: ProjectTask;
  facts: CardFacts;
  locationName: (id: string) => string | undefined;
  onOpen: (task: ProjectTask) => void;
  onMoveTo: (task: ProjectTask, status: ProjectStatus) => void;
  isDragging?: boolean;
  isOverlay?: boolean;
  /** Respect prefers-reduced-motion for sortable transitions. */
  reduced?: boolean;
}

/** Static card content — also used inside the drag overlay. */
export function TaskCardContent({
  task,
  facts,
  locationName,
  onOpen,
  onMoveTo,
  isDragging,
  isOverlay,
}: TaskCardProps) {
  return (
    <article
      className={styles["proj-card"]}
      data-dragging={isDragging ? "true" : undefined}
      data-overlay={isOverlay ? "true" : undefined}
      style={isOverlay ? { width: "100%" } : undefined}
    >
      <div className={styles["proj-cardtop"]}>
        <button
          type="button"
          className={styles["proj-cardtitle"]}
          style={{
            background: "none",
            border: "none",
            padding: 0,
            margin: 0,
            cursor: "pointer",
            textAlign: "left",
            font: "inherit",
            color: "inherit",
          }}
          onClick={() => onOpen(task)}
          tabIndex={isOverlay ? -1 : undefined}
        >
          {task.title}
        </button>
        <div className={styles["proj-cardmenu"]}>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <span
                  role="button"
                  aria-label={`Task actions for ${task.title}`}
                  className={styles["proj-iconbtn"]}
                  style={{ cursor: "pointer" }}
                  tabIndex={isOverlay ? -1 : undefined}
                >
                  <MoreVerticalIcon size={14} />
                </span>
              }
            />
            <DropdownMenuContent align="end" sideOffset={4}>
              <DropdownMenuItem onClick={() => onOpen(task)}>Open details</DropdownMenuItem>
              <DropdownMenuGroup>
                <DropdownMenuLabel>Move to…</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {(Object.keys(STATUS_LABELS) as ProjectStatus[])
                  .filter((s) => s !== task.status)
                  .map((s) => (
                    <DropdownMenuItem key={s} onClick={() => onMoveTo(task, s)}>
                      {STATUS_LABELS[s]}
                    </DropdownMenuItem>
                  ))}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div className={styles["proj-cardmeta"]}>
        <div className={styles["proj-metaleft"]}>
          {task.assigneeName ? (
            <span className={styles["proj-tag"]}>{task.assigneeName}</span>
          ) : (
            <span className={styles["proj-tag"]}>Unassigned</span>
          )}
          <ScopeTags task={task} locationName={locationName} />
        </div>
        <div className={styles["proj-metaright"]}>
          {task.urgency === "high" && (
            <span className={styles["proj-tag"]} data-kind="high">
              Urgent
            </span>
          )}
          {task.importance === "high" && (
            <span className={styles["proj-tag"]} data-kind="warn">
              Important
            </span>
          )}
          {facts.dueText && (
            <span className={styles["proj-tag"]} data-kind={facts.overdue ? "high" : facts.dueKind === "followup" ? undefined : undefined}>
              {facts.dueText}
            </span>
          )}
        </div>
      </div>

      {facts.checklistTotal > 0 && (
        <div className={styles["proj-cardcheck"]}>
          <CheckSquareIcon size={12} style={{ flexShrink: 0 }} />
          <span className={styles["proj-checkbar"]} aria-hidden>
            <span
              className={styles["proj-checkbar-fill"]}
              style={{ width: `${Math.round((facts.checklistDone / Math.max(1, facts.checklistTotal)) * 100)}%` }}
            />
          </span>
          <span>
            {facts.checklistDone}/{facts.checklistTotal}
          </span>
        </div>
      )}
    </article>
  );
}

/**
 * Sortable wrapper: the whole card carries the drag listeners (activation
 * distance keeps clicks working; the touch sensor requires a hold before a
 * drag starts so vertical scrolling stays possible), with a text-level
 * alternative in the "Move to…" menu.
 */
export function SortableTaskCard(props: TaskCardProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: props.task.id,
    data: { type: "task", status: props.task.status },
  });
  const style: React.CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition: props.reduced === true ? undefined : transition ?? undefined,
    opacity: isDragging ? 0.4 : undefined,
  };
  return (
    <div
      ref={setNodeRef}
      data-ghost={isDragging ? "true" : undefined}
      style={style}
      {...attributes}
      {...listeners}
    >
      <TaskCardContent {...props} isDragging={false} />
    </div>
  );
}
