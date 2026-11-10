"use client";

import * as React from "react";
import {
  ArchiveIcon,
  CircleStopIcon,
  Columns3Icon,
  ListIcon,
  LoaderIcon,
  PlusIcon,
  RotateCcwIcon,
  WifiOffIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import type {
  ProjectStatus,
  ProjectTask,
  ProjectsFilters,
  ProjectsSortMode,
  ProjectsViewMode,
} from "../types";
import { PROJECT_STATUSES } from "../types";
import styles from "../projects.module.css";
import { useProjects } from "../lib/useProjects";
import { bangkokToday } from "../lib/time";
import {
  applyFilters,
  archivedTasksOf,
  columnTasks,
  computeCardFacts,
  filtersActive,
  listSortTasks,
} from "../lib/board";
import { BoardGrid, type Movement } from "./BoardGrid";
import { ListView } from "./ListView";
import { FiltersBar } from "./FiltersBar";
import { TaskDrawer, type TaskDraft } from "./TaskDrawer";

const EMPTY_FILTERS: ProjectsFilters = {
  query: "",
  locationIds: [],
  includeCrossShop: true,
  assignee: null,
  urgency: null,
  importance: null,
  horizon: null,
  overdueOnly: false,
};

type Prefs = {
  view: ProjectsViewMode;
  sort: ProjectsSortMode;
  filters: ProjectsFilters;
};

function prefsKey(email: string): string {
  return `capybara-projects-prefs:v1:${email.toLowerCase()}`;
}

function loadPrefs(email: string | null | undefined): Partial<Prefs> {
  if (!email || typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(prefsKey(email));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<Prefs>;
    return parsed ?? {};
  } catch {
    return {};
  }
}

function savePrefs(email: string, prefs: Partial<Prefs>) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(prefsKey(email), JSON.stringify(prefs));
  } catch {
    /* private mode: preferences stay local-visible only */
  }
}

const FMT_CLOCK = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" });

export function ProjectsClient() {
  const store = useProjects();
  const [prefsLoadedFor, setPrefsLoadedFor] = React.useState<string | null>(null);
  const [view, setView] = React.useState<ProjectsViewMode>("board");
  const [sort, setSort] = React.useState<ProjectsSortMode>("manual");
  const [filters, setFilters] = React.useState<ProjectsFilters>(EMPTY_FILTERS);
  const [showArchived, setShowArchived] = React.useState(false);
  const [drawer, setDrawer] = React.useState<
    | { mode: "open"; taskId: string }
    | { mode: "create"; status?: ProjectStatus }
    | null
  >(null);
  const lastAttempt = React.useRef<{ taskId: string; draft: TaskDraft; fields: Partial<ProjectTask> & { archived?: boolean } } | null>(null);

  const email = store.me?.email ?? null;

  // Personal preferences (per account): view, sort, filters — separate from shared data.
  React.useEffect(() => {
    if (!email || prefsLoadedFor === email) return;
    const stored = loadPrefs(email);
    const prefersList =
      typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches;
    setView(stored.view ?? (prefersList ? "list" : "board"));
    setSort(stored.sort ?? "manual");
    setFilters({ ...EMPTY_FILTERS, ...(stored.filters ?? {}) });
    setPrefsLoadedFor(email);
  }, [email, prefsLoadedFor]);

  React.useEffect(() => {
    if (!email || prefsLoadedFor !== email) return;
    savePrefs(email, { view, sort, filters });
  }, [email, view, sort, filters, prefsLoadedFor]);

  const todayIso = React.useMemo(() => bangkokToday(), []);

  const locationName = React.useCallback(
    (id: string) => store.locations.find((l) => l.id === id)?.name,
    [store.locations],
  );

  const filteredActive = React.useMemo(
    () =>
      applyFilters(
        Object.values(store.tasks).filter((t) => !t.archivedAt),
        filters,
        {
          meId: store.me?.id ?? "",
          todayIso,
        },
      ),
    [store.tasks, filters, store.me?.id, todayIso],
  );

  const columns = React.useMemo(
    () => columnTasks(filteredActive, PROJECT_STATUSES),
    [filteredActive],
  );

  const listTasks = React.useMemo(
    () => listSortTasks(filteredActive, sort, PROJECT_STATUSES),
    [filteredActive, sort],
  );

  const archived = React.useMemo(() => archivedTasksOf(store.tasks), [store.tasks]);
  const noTasksAtAll = store.tasks && Object.keys(store.tasks).length === 0;
  const filterActive = filtersActive(filters);

  const moveTask = React.useCallback(
    async (task: ProjectTask, next: Movement) => {
      const res = await store.moveTask(task, next);
      if (res.conflict) {
        toast.error("Someone updated this task — showing the current state.");
      } else if (!res.ok) {
        toast.error("Move cancelled.");
      }
    },
    [store],
  );

  const moveTo = React.useCallback(
    (task: ProjectTask, status: ProjectStatus) => {
      void moveTask(task, { status, mode: filterActive ? "append" : "top", afterId: null });
    },
    [filterActive, moveTask],
  );

  const openTask = (task: ProjectTask) => setDrawer({ mode: "open", taskId: task.id });
  const openCreate = (status?: ProjectStatus) => setDrawer({ mode: "create", status });

  const conflict = store.conflict;
  const drawerTask =
    drawer?.mode === "open" ? store.tasks[drawer.taskId] ?? null : null;
  const drawerConflictCurrent = conflict && conflict.taskId === drawerTask?.id ? conflict.current : null;

  /* ── Drawer callbacks ────────────────────────────────────────────────────── */

  const createDraft = React.useCallback(
    async (draft: TaskDraft, status: ProjectStatus) => {
      if (drawer?.mode !== "create") return { ok: false } as const;
      const res = await store.createTask({ ...draft }, status);
      if (!res.ok) return { ok: false, error: res.error } as const;
      return { ok: true } as const;
    },
    [drawer, store],
  );

  const saveDraft = React.useCallback(
    async (
      draft: TaskDraft,
      options: { archived?: boolean },
      retryWithVersion?: number,
    ): Promise<{ ok: boolean; conflict?: boolean }> => {
      if (!drawerTask) return { ok: false };
      const generation = retryWithVersion ?? drawerTask.version;
      const fields = {
        title: draft.title,
        description: draft.description,
        assigneeId: draft.assigneeId,
        isCrossShop: draft.isCrossShop,
        locationIds: draft.locationIds,
        importance: draft.importance,
        urgency: draft.urgency,
        horizon: draft.horizon,
        nextAction: draft.nextAction,
        dueDate: draft.dueDate || null,
        followUpDate: draft.followUpDate || null,
        checklist: draft.checklist,
        links: draft.links,
        archived: options.archived,
      };
      lastAttempt.current = { taskId: drawerTask.id, draft, fields };
      const res = await store.saveTask({ ...drawerTask, version: generation }, fields);
      if (res.conflict) return { ok: false, conflict: true };
      return res;
    },
    [drawerTask, store],
  );

  const retryConflict = React.useCallback(() => {
    const conflict = store.conflict;
    const attempt = lastAttempt.current;
    if (!conflict || !attempt || conflict.taskId !== attempt.taskId) {
      toast.error("Nothing to retry — reopen the task and try again.");
      return;
    }
    const current = conflict.current;
    // Re-submit preserving the user's unsaved input; only the version refreshes.
    void (async () => {
      const res = await store.saveTask(
        { ...attempt.draft, id: attempt.taskId, version: current.version, status: current.status, position: current.position } as ProjectTask,
        attempt.fields,
      );
      lastAttempt.current = attempt;
      if (res.ok) {
        toast.success("Saved with your changes.");
        setDrawer(null);
      } else if (!res.conflict) {
        toast.error("Could not retry saving.");
      }
    })();
  }, [store]);

  const loadConflict = React.useCallback(() => {
    // The drawer re-syncs from `conflictCurrent`; dropping the conflict banner.
    setDrawer(null);
    toast.info("Loaded the version on record — your changes were discarded.");
  }, []);

  /* ── Header / status line ───────────────────────────────────────────────── */

  const syncLabel =
    store.status === "loading"
      ? "Loading…"
      : store.refreshError
        ? "Refresh failed"
        : store.lastSyncAt
          ? `Updated ${FMT_CLOCK.format(new Date(store.lastSyncAt)).replace(/^0/, "")}`
          : "";

  return (
    <div className={styles["proj-main"]}>
      <div className={styles["proj-head"]}>
        <div className={styles["proj-head-titles"]}>
          <h1 className={styles["proj-title"]}>Projects</h1>
        </div>
        <div className={styles["proj-head-actions"]}>
          {store.savingCount > 0 ? (
            <span className={styles["proj-savechip"]} data-state="saving">
              <LoaderIcon size={11} className={styles["proj-spin"]} /> Saving…
            </span>
          ) : store.conflict ? (
            <span className={styles["proj-savechip"]} data-state="error">
              <CircleStopIcon size={11} /> Change pending
            </span>
          ) : null}
          {syncLabel && (
            <span className={styles["proj-sync"]}>
              <span
                className={styles["proj-dot"]}
                data-tone={store.refreshError ? "failed" : "ok"}
              />
              {syncLabel}
            </span>
          )}
          <Button
            variant="primary"
            size="md"
            onClick={() => openCreate()}
            disabled={store.status !== "ready"}
          >
            <PlusIcon size={14} /> New task
          </Button>
        </div>
      </div>

      {store.status === "loading" ? (
        <LoadingState view={view} />
      ) : store.status === "error" ? (
        <div
          style={{
            border: "1px solid var(--ui-negative)",
            background: "var(--ui-negative-soft)",
            color: "var(--ui-negative)",
            borderRadius: "var(--ui-radius-md)",
            padding: "14px 16px",
            display: "flex",
            gap: 12,
            alignItems: "center",
            flexWrap: "wrap",
            marginTop: 8,
          }}
          role="alert"
        >
          <WifiOffIcon size={15} />
          <div style={{ display: "flex", flexDirection: "column", gap: 2, flex: 1, minWidth: 200 }}>
            <span style={{ fontWeight: 550 }}>{store.boardError ?? "Could not load the board."}</span>
            <span style={{ fontSize: 12.5 }}>
              {store.boardError?.includes("Forbidden")
                ? "Your account is not part of this board. Ask the other participant to add you."
                : "Check your connection, then retry."}
            </span>
          </div>
          <Button variant="secondary" size="sm" onClick={() => store.reload()}>
            <RotateCcwIcon size={13} /> Retry
          </Button>
        </div>
      ) : (
        <>
          <div className={styles["proj-toolbar"]}>
            <div className={styles["proj-toolbar-left"]} role="tablist" aria-label="View">
              <button
                type="button"
                role="tab"
                className={styles["proj-tab"]}
                aria-selected={view === "board"}
                data-active={view === "board"}
                onClick={() => setView("board")}
              >
                <Columns3Icon size={13} /> Board
              </button>
              <button
                type="button"
                role="tab"
                className={styles["proj-tab"]}
                aria-selected={view === "list"}
                data-active={view === "list"}
                onClick={() => setView("list")}
              >
                <ListIcon size={13} /> List
              </button>
            </div>
            <div style={{ display: "flex", gap: 10, alignItems: "center", paddingBottom: 8 }}>
              {archived.length > 0 && (
                <button
                  type="button"
                  className={styles["proj-pill"]}
                  aria-pressed={showArchived}
                  data-active={showArchived ? "true" : undefined}
                  onClick={() => setShowArchived((v) => !v)}
                >
                  <ArchiveIcon size={12} /> Archived ({archived.length})
                </button>
              )}
            </div>
          </div>

          <FiltersBar
            filters={filters}
            participants={store.participants}
            locations={store.locations}
            meId={store.me?.id ?? ""}
            onFilters={setFilters}
            onClear={() => setFilters(EMPTY_FILTERS)}
          />

          {store.refreshError && (
            <div className={styles["proj-error"]} role="alert">
              <WifiOffIcon size={14} />
              <span>{store.refreshError}</span>
              <Button variant="secondary" size="sm" onClick={() => store.reload()}>
                Retry now
              </Button>
              <span style={{ marginLeft: "auto", fontSize: 12, opacity: 0.85 }}>
                The board below shows the last loaded state.
              </span>
            </div>
          )}

          {noTasksAtAll ? (
            <EmptyState
              title="No tasks yet"
              body={
                store.boardError
                  ? undefined
                  : "Create the first task — an idea, an improvement, a follow-up. Pick a shop scope, an assignee, or leave it open."
              }
              action={
                <Button variant="primary" size="md" onClick={() => openCreate()}>
                  <PlusIcon size={14} /> New task
                </Button>
              }
            />
          ) : filteredActive.length === 0 ? (
            <EmptyState
              title={filterActive ? "No tasks match these filters" : "No tasks in this view"}
              body={
                filterActive
                  ? "Try widening the search, or one of the filters."
                  : undefined
              }
              action={
                filterActive ? (
                  <Button variant="secondary" size="md" onClick={() => setFilters(EMPTY_FILTERS)}>
                    Clear all filters
                  </Button>
                ) : null
              }
            />
          ) : view === "board" ? (
            <BoardGrid
              columns={columns}
              locationName={locationName}
              reorderEnabled={!filterActive}
              todayIso={todayIso}
              onOpen={openTask}
              onMove={(t, m) => void moveTask(t, m)}
              onCreate={(s) => openCreate(s)}
            />
          ) : (
            <ListView
              tasks={listTasks}
              factsOf={(t) => computeCardFacts(t, todayIso)}
              locationName={locationName}
              sort={sort}
              onSortChange={setSort}
              onOpen={openTask}
              onMoveTo={moveTo}
            />
          )}

          {showArchived && (
            <div className={styles["proj-archived"]}>
              <div className={styles["proj-archivedhead"]}>
                <span className={styles["proj-archived-title"]}>
                  Archived tasks ({archived.length})
                </span>
                <Button variant="ghost" size="sm" onClick={() => setShowArchived(false)}>
                  Hide
                </Button>
              </div>
              <div className={styles["proj-archivedlist"]}>
                {archived.map((task) => (
                  <ArchivedCard
                    key={task.id}
                    task={task}
                    locationName={locationName}
                    onOpen={() => openTask(task)}
                    onRestore={() => {
                      void (async () => {
                        const res = await store.saveTask(task, {
                          title: task.title,
                          description: task.description,
                          assigneeId: task.assigneeId,
                          isCrossShop: task.isCrossShop,
                          locationIds: task.locationIds,
                          importance: task.importance,
                          urgency: task.urgency,
                          horizon: task.horizon,
                          nextAction: task.nextAction,
                          dueDate: task.dueDate,
                          followUpDate: task.followUpDate,
                          checklist: task.checklist,
                          links: task.links,
                          archived: false,
                        });
                        if (res.ok) toast.success("Task restored");
                        else toast.error(res.conflict ? "Task changed meanwhile — try again." : "Could not restore.");
                      })();
                    }}
                  />
                ))}
              </div>
            </div>
          )}

          <TaskDrawer
            open={!!drawer}
            mode={drawer?.mode === "create" ? "create" : "edit"}
            task={drawerTask}
            initialStatus={drawer?.mode === "create" ? drawer.status : undefined}
            conflictCurrent={drawerConflictCurrent}
            conflict={drawerConflictCurrent != null}
            participants={store.participants}
            locations={store.locations}
            meId={store.me?.id ?? ""}
            saving={drawerTask ? !!store.savingTasks[drawerTask.id] : false}
            onClose={() => setDrawer(null)}
            onCreateDraft={(draft, status) => void createDraft(draft, status)}
            onSaveDraft={(draft, options) => void saveDraft(draft, options)}
            onLoadConflict={loadConflict}
            onRetryConflict={retryConflict}
            postComment={(text) => store.postComment(drawerTask?.id ?? "", text)}
          />
        </>
      )}
    </div>
  );
}

function LoadingState({ view }: { view: ProjectsViewMode }) {
  return (
    <div style={{ display: "flex", gap: 10, marginTop: 12, overflow: "hidden" }} aria-busy>
      {view === "board"
        ? [0, 1, 2, 3, 4].map((i) => (
            <div key={i} style={{ flex: "1 1 0", minWidth: 0 }}>
              <div className={styles["proj-skeleton"]} style={{ height: 22, width: "60%", marginBottom: 8 }} />
              <div className={styles["proj-skeleton"]} style={{ height: 72, marginBottom: 8 }} />
              <div className={styles["proj-skeleton"]} style={{ height: 72 }} />
            </div>
          ))
        : [0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className={styles["proj-skeleton"]} style={{ height: 44 }} />
          ))}
    </div>
  );
}

function EmptyState({ title, body, action }: { title: string; body?: string; action?: React.ReactNode }) {
  return (
    <div className={styles["proj-empty"]}>
      <span className={styles["proj-empty-title"]}>{title}</span>
      {body && <span className={styles["proj-empty-body"]}>{body}</span>}
      {action}
    </div>
  );
}

function ArchivedCard({
  task,
  locationName,
  onOpen,
  onRestore,
}: {
  task: ProjectTask;
  locationName: (id: string) => string | undefined;
  onOpen: () => void;
  onRestore: () => void;
}) {
  const shops = task.isCrossShop ? ["Cross-shop"] : task.locationIds.map((id) => locationName(id) ?? "Shop");
  return (
    <div
      style={{
        border: "1px solid var(--ui-line)",
        borderRadius: "var(--ui-radius-md)",
        background: "var(--ui-panel)",
        padding: "10px 11px",
        display: "flex",
        flexDirection: "column",
        gap: 6,
      }}
    >
      <button
        type="button"
        style={{
          background: "none",
          border: "none",
          padding: 0,
          font: "inherit",
          color: "var(--ui-fg-1)",
          textAlign: "left",
          cursor: "pointer",
          fontWeight: 550,
          fontSize: 13,
        }}
        onClick={onOpen}
      >
        {task.title}
      </button>
      <div style={{ display: "flex", gap: 4, flexWrap: "wrap", alignItems: "center" }}>
        <span className={styles["proj-tag"]}>{task.assigneeName ?? "Unassigned"}</span>
        <span className={styles["proj-tag"]}>{shops.length === 1 ? shops[0] : `${shops[0]} +${shops.length - 1}`}</span>
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <Button variant="secondary" size="sm" onClick={onRestore}>
          <RotateCcwIcon size={12} /> Restore
        </Button>
      </div>
    </div>
  );
}
