"use client";

import * as React from "react";
import {
  MoreVerticalIcon,
  StoreIcon,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import type { ProjectStatus, ProjectTask, ProjectsSortMode } from "../types";
import { STATUS_LABELS as LABELS } from "../types";
import styles from "../projects.module.css";
import type { CardFacts } from "../lib/board";

export interface ListViewProps {
  tasks: ProjectTask[];
  factsOf: (task: ProjectTask) => CardFacts;
  locationName: (id: string) => string | undefined;
  sort: ProjectsSortMode;
  onSortChange: (m: ProjectsSortMode) => void;
  onOpen: (task: ProjectTask) => void;
  onMoveTo: (task: ProjectTask, status: ProjectStatus) => void;
}


export function ListView({ tasks, factsOf, locationName, sort, onSortChange, onOpen, onMoveTo }: ListViewProps) {
  return (
    <div className={styles["proj-list"]} role="list" aria-label="Tasks list">
      <SortHeader sort={sort} onSortChange={onSortChange} />
      {tasks.map((task) => {
        const facts = factsOf(task);
        const shops = task.isCrossShop
          ? ["Cross-shop"]
          : task.locationIds.map((id) => locationName(id) ?? "Shop");
        return (
          <ListRow
            key={task.id}
            task={task}
            facts={facts}
            shops={shops}
            onOpen={onOpen}
            onMoveTo={onMoveTo}
          />
        );
      })}
    </div>
  );
}

function SortHeader({ sort, onSortChange }: { sort: ProjectsSortMode; onSortChange: (sort: ProjectsSortMode) => void }) {
  const options: Array<{ id: ProjectsSortMode; label: string }> = [
    { id: "manual", label: "Manual order" },
    { id: "due", label: "Due date" },
    { id: "updated", label: "Recently updated" },
  ];
  return (
    <div
      className={styles["proj-listrow"]}
      style={{ borderBottom: "none", cursor: "default", paddingBottom: 2 }}
      role="presentation"
    >
      <div style={{ display: "flex", gap: 4 }}>
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            className={styles["proj-pill"]}
            data-active={sort === o.id ? "true" : undefined}
            aria-pressed={sort === o.id}
            onClick={() => onSortChange(o.id)}
            style={{ height: 24, fontSize: 11.5 }}
          >
            {o.label}
          </button>
        ))}
      </div>
      <div />
      <div />
      <div />
      <div />
    </div>
  );
}

function ListRow({
  task,
  facts,
  shops,
  onOpen,
  onMoveTo,
}: {
  task: ProjectTask;
  facts: CardFacts;
  shops: string[];
  onOpen: (task: ProjectTask) => void;
  onMoveTo: (task: ProjectTask, status: ProjectStatus) => void;
}) {
  return (
    <button
      type="button"
      role="listitem"
      className={styles["proj-listrow"]}
      onClick={() => onOpen(task)}
      aria-label={`Open task: ${task.title}`}
    >
      <div className={styles["proj-list-main"]}>
        <span className={styles["proj-list-title"]}>{task.title}</span>
        <span className={styles["proj-list-sub"]}>
          <span className={styles["proj-tag"]}>
            {task.assigneeName ?? "Unassigned"}
          </span>
          <span className={styles["proj-tag"]}>
            <StoreIcon size={10} />
            {shops.length === 1 ? shops[0] : `${shops[0]} +${shops.length - 1}`}
          </span>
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
          {facts.checklistTotal > 0 && (
            <span className={styles["proj-tag"]}>
              {facts.checklistDone}/{facts.checklistTotal}
            </span>
          )}
        </span>
        {task.status !== "done" && task.dueDate && (
          <span
            className={styles["proj-list-sub"]}
            style={{ color: facts.overdue ? "var(--ui-negative)" : "var(--ui-fg-4)" }}
          >
            {facts.dueText ?? null}
          </span>
        )}
      </div>
      <div className={styles["proj-listcell"]} style={{ color: facts.overdue ? "var(--ui-negative)" : "var(--ui-fg-2)" }}>
        {facts.overdue ? "Overdue" : (facts.dueText ?? "—")}
      </div>
      <div className={styles["proj-listcell"]}>{LABELS[task.status as keyof typeof LABELS]}</div>
      <div className={styles["proj-listcell"]}>{task.assigneeName ?? "—"}</div>
      <div className={styles["proj-listcell"]} style={{ display: "flex", justifyContent: "flex-end" }}>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <span
                role="button"
                aria-label={`Task actions for ${task.title}`}
                className={styles["proj-iconbtn"]}
                onClick={(e) => e.stopPropagation()}
                style={{ cursor: "pointer" }}
              >
                <MoreVerticalIcon size={14} />
              </span>
            }
          />
          <DropdownMenuContent align="end" sideOffset={4} onClick={(e: React.MouseEvent) => e.stopPropagation()}>
            <DropdownMenuItem onClick={() => onOpen(task)}>Open details</DropdownMenuItem>
            <DropdownMenuGroup>
              <DropdownMenuLabel>Move to…</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {(Object.keys(LABELS) as ProjectStatus[])
                .filter((s) => s !== task.status)
                .map((s) => (
                  <DropdownMenuItem key={s} onClick={() => onMoveTo(task, s)}>
                    {LABELS[s]}
                  </DropdownMenuItem>
                ))}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </button>
  );
}

