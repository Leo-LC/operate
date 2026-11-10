"use client";

import * as React from "react";
import { PlusIcon } from "lucide-react";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from "@dnd-kit/sortable";
import type { ProjectStatus, ProjectTask, TaskMoveMode } from "../types";
import { STATUS_LABELS } from "../types";
import styles from "../projects.module.css";
import { SortableTaskCard, TaskCardContent } from "./TaskCard";
import { computeCardFacts, type CardFacts } from "../lib/board";
import { useReducedMotion } from "../lib/useReducedMotion";

export interface Movement {
  status: ProjectStatus;
  mode: TaskMoveMode;
  afterId?: string | null;
}

export interface BoardGridProps {
  columns: Array<{ status: ProjectStatus; tasks: ProjectTask[] }>;
  locationName: (id: string) => string | undefined;
  /** False when filters are active: cross-column moves append; no reordering. */
  reorderEnabled: boolean;
  todayIso: string;
  onOpen: (task: ProjectTask) => void;
  onMove: (task: ProjectTask, next: Movement) => void;
  onCreate: (status: ProjectStatus) => void;
}

interface ColumnProps extends Pick<BoardGridProps, "locationName" | "reorderEnabled" | "todayIso" | "onOpen" | "onMove" | "onCreate"> {
  status: ProjectStatus;
  tasks: ProjectTask[];
  reduced: boolean;
}

function Column({ status, tasks, locationName, reorderEnabled, todayIso, onOpen, onMove, onCreate, reduced }: ColumnProps) {
  const { setNodeRef, isOver } = useDroppable({
    id: `col:${status}`,
    data: { type: "column", status },
  });
  return (
    <div
      ref={setNodeRef}
      className={styles["proj-col"]}
      data-dragover={isOver ? "true" : undefined}
      aria-label={`${STATUS_LABELS[status]} column, ${tasks.length} tasks`}
    >
      <div className={styles["proj-colhead"]}>
        <span className={styles["proj-coltitle"]}>{STATUS_LABELS[status]}</span>
        <span className={styles["proj-colcount"]}>{tasks.length}</span>
      </div>
      <SortableContext items={tasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
        {tasks.length === 0 && (
          <div className={styles["proj-colhead"]} style={{ color: "var(--ui-fg-4)", fontSize: 12, padding: "10px 6px" }}>
            Nothing here
          </div>
        )}
        {tasks.map((task) => (
          <SortableTaskCard
            key={task.id}
            task={task}
            facts={computeCardFacts(task, todayIso)}
            locationName={locationName}
            onOpen={onOpen}
            onMoveTo={(t, s) => onMove(t, { status: s, mode: reorderEnabled ? "top" : "append" })}
            reduced={reduced}
          />
        ))}
        <button type="button" className={styles["proj-addlink"]} onClick={() => onCreate(status)}>
          <PlusIcon size={13} /> New task
        </button>
      </SortableContext>
    </div>
  );
}

export function BoardGrid({ columns, reorderEnabled, onOpen, onMove, onCreate, locationName, todayIso }: BoardGridProps) {
  const reduced = useReducedMotion();
  const [activeTask, setActiveTask] = React.useState<ProjectTask | null>(null);

  const visibleLists = React.useMemo(() => {
    const map = new Map<ProjectStatus, ProjectTask[]>();
    for (const c of columns) map.set(c.status, c.tasks);
    return map;
  }, [columns]);

  const sensors = useSensors(
    // Small activation distance keeps clicks on the card working.
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    // Touch requires a deliberate hold so scrolling is never hijacked.
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const handleStart = React.useCallback((event: DragStartEvent) => {
    const task = (event.active.data.current?.task as ProjectTask | undefined) ?? null;
    setActiveTask(task);
  }, []);

  const handleEnd = React.useCallback(
    (event: DragEndEvent) => {
      setActiveTask(null);
      const dragged = event.active.data.current?.task as ProjectTask | undefined;
      const over = event.over;
      if (!dragged || !over) return;
      if (String(event.active.id) === String(over.id)) return;

      const overData = over.data.current as { type?: string; status?: ProjectStatus | null } | undefined;
      const destStatus: ProjectStatus | null =
        overData?.type === "column" || overData?.type === "task"
          ? (overData.status ?? null)
          : findStatusOf(String(over.id), visibleLists);
      if (!destStatus) return;

      const midOf = (rect: DOMRect | null) => (rect ? rect.top + rect.height / 2 : null);
      const translated = event.active.rect.current.translated;
      const droppedAbove = (() => {
        const a = midOf(translated as DOMRect | null);
        const b = midOf(over.rect as DOMRect | null);
        return a !== null && b !== null ? a < b : false;
      })();

      if (destStatus === dragged.status) {
        if (overData?.type === "column") return; // dropped back on its own column
        if (!reorderEnabled) {
          onMove(dragged, { status: destStatus, mode: "top" });
          return;
        }
        onMove(dragged, { status: destStatus, mode: droppedAbove ? "before" : "after", afterId: String(over.id) });
        return;
      }

      // Cross-column: with active filters, append to the canonical bottom.
      if (!reorderEnabled) {
        onMove(dragged, { status: destStatus, mode: "append", afterId: null });
        return;
      }
      if (overData?.type === "column") {
        onMove(dragged, { status: destStatus, mode: "append", afterId: null });
        return;
      }
      const destList = visibleLists.get(destStatus) ?? [];
      if (droppedAbove && destList[0]?.id === String(over.id)) {
        onMove(dragged, { status: destStatus, mode: "top", afterId: null });
      } else if (destList.length === 0) {
        onMove(dragged, { status: destStatus, mode: "append", afterId: null });
      } else {
        onMove(dragged, { status: destStatus, mode: droppedAbove ? "before" : "after", afterId: String(over.id) });
      }
    },
    [onMove, reorderEnabled, visibleLists],
  );

  const factsOf = React.useCallback(
    (task: ProjectTask): CardFacts => computeCardFacts(task, todayIso),
    [todayIso],
  );

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={handleStart}
      onDragEnd={handleEnd}
      onDragCancel={() => setActiveTask(null)}
    >
      <div className={styles["proj-boardscroll"]}>
        <div className={styles["proj-board"]}>
          {columns.map((c) => (
            <Column
              key={c.status}
              status={c.status}
              tasks={c.tasks}
              locationName={locationName}
              reorderEnabled={reorderEnabled}
              todayIso={todayIso}
              onOpen={onOpen}
              onMove={onMove}
              onCreate={onCreate}
              reduced={reduced}
            />
          ))}
        </div>
      </div>
      <DragOverlay dropAnimation={reduced ? null : undefined}>
        {activeTask ? (
          <div style={{ width: 252 }}>
            <TaskCardContent
              task={activeTask}
              facts={factsOf(activeTask)}
              locationName={locationName}
              onOpen={() => undefined}
              onMoveTo={() => undefined}
              isOverlay
            />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

function findStatusOf(id: string, visibleLists: Map<ProjectStatus, ProjectTask[]>): ProjectStatus | null {
  const entries = Array.from(visibleLists.entries());
  for (const entry of entries) {
    const status = entry[0];
    const list = entry[1];
    if (list.some((t: ProjectTask) => t.id === id)) return status;
  }
  return null;
}
