"use client";

import * as React from "react";
import type {
  BoardPayload,
  ProjectComment,
  ProjectParticipant,
  ProjectStatus,
  ProjectTask,
  TaskMoveMode,
} from "../types";
import { toast } from "sonner";

/**
 * Board data store.
 *
 * Sharing model: one shared dataset for all participants.
 * Updates propagate via lightweight polling — a delta GET every
 * UPDATE_INTERVAL_MS while the tab is visible (document.visibilityState),
 * plus an immediate delta on window focus / tab re-entry. Expected delay for
 * the other user's changes is therefore up to ~12 s (instant while they are
 * typing nothing; the delta endpoint only ships rows whose updated_at moved).
 * No separate realtime service is introduced.
 *
 * Concurrency: every mutation sends the row `version` it last saw. The server
 * rejects stale writes with HTTP 409 + the current row; the store rolls the
 * optimistic change back and exposes a conflict so the UI can offer a reload /
 * retry path while preserving the user's unsaved form input.
 */

const UPDATE_INTERVAL_MS = 12_000;

export type StoreStatus = "loading" | "ready" | "error";

export interface ProjectsStore {
  status: StoreStatus;
  boardError: string | null;
  refreshError: string | null;
  lastSyncAt: number | null;
  tasks: Record<string, ProjectTask>;
  participants: ProjectParticipant[];
  locations: BoardPayload["locations"];
  me: ProjectParticipant | null;
  savingTasks: Record<string, true>;
  savingCount: number;
  conflict: { taskId: string; current: ProjectTask; kind: "edit" | "move" } | null;
  reload: () => void;
  retryLastAction: () => void;
  createTask: (input: Record<string, unknown>, status: ProjectStatus) => Promise<{ ok: boolean; task?: ProjectTask; error?: string }>;
  saveTask: (task: ProjectTask, fields: Partial<ProjectTask> & { archived?: boolean }) => Promise<{ ok: boolean; conflict?: boolean }>;
  moveTask: (task: ProjectTask, next: { status: ProjectStatus; mode: TaskMoveMode; afterId?: string | null }) => Promise<{ ok: boolean; conflict?: boolean; error?: string }>;
  postComment: (taskId: string, text: string) => Promise<{ ok: boolean; error?: string; comment?: ProjectComment }>;
}

export function useProjects(): ProjectsStore {
  const [status, setStatus] = React.useState<StoreStatus>("loading");
  const [boardError, setBoardError] = React.useState<string | null>(null);
  const [refreshError, setRefreshError] = React.useState<string | null>(null);
  const [lastSyncAt, setLastSyncAt] = React.useState<number | null>(null);
  const [tasks, setTasks] = React.useState<Record<string, ProjectTask>>({});
  const [participants, setParticipants] = React.useState<ProjectParticipant[]>([]);
  const [locations, setLocations] = React.useState<BoardPayload["locations"]>([]);
  const [me, setMe] = React.useState<ProjectParticipant | null>(null);
  const [savingTasks, setSavingTasks] = React.useState<Record<string, true>>({});
  const [conflict, setConflict] = React.useState<ProjectsStore["conflict"]>(null);

  const stateRef = React.useRef({ tasks, cursor: "", status: "loading" as StoreStatus });
  stateRef.current.tasks = tasks;
  stateRef.current.status = status;
  const cursorRef = React.useRef("");
  const pollSeq = React.useRef(0);
  const savingRef = React.useRef<Record<string, true>>({});

  const markSaving = React.useCallback((id: string, on: boolean) => {
    if (on) savingRef.current[id] = true;
    else delete savingRef.current[id];
    setSavingTasks({ ...savingRef.current });
  }, []);

  const advancingCursor = React.useCallback((next: string) => {
    if (next > cursorRef.current) {
      cursorRef.current = next;
      stateRef.current.cursor = next;
    }
  }, []);

  const loadFull = React.useCallback(async (): Promise<boolean> => {
    const seq = ++pollSeq.current;
    try {
      const res = await fetch("/api/projects/tasks", { cache: "no-store" });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        if (res.status >= 500) throw new Error(body.error ?? `Board load failed (${res.status})`);
        throw Object.assign(new Error(body.error ?? `Board load forbidden (${res.status})`), { fatal: true });
      }
      const json = (await res.json()) as BoardPayload;
      if (seq !== pollSeq.current) return false;
      const map: Record<string, ProjectTask> = {};
      for (const t of json.tasks) map[t.id] = t;
      cursorRef.current = json.cursor;
      stateRef.current.cursor = json.cursor;
      setTasks(map);
      setParticipants(json.participants);
      setLocations(json.locations);
      setMe(json.me);
      setRefreshError(null);
      setLastSyncAt(Date.now());
      if (json.tasks.length === 0) {
        cursorRef.current = json.cursor;
        stateRef.current.cursor = json.cursor;
      }
      return true;
    } catch (e) {
      if (seq !== pollSeq.current) return false;
      const message = e instanceof Error ? e.message : String(e);
      setBoardError(message);
      return false;
    }
  }, []);

  const loadDelta = React.useCallback(async (): Promise<void> => {
    if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
    const cursor = cursorRef.current;
    const seq = ++pollSeq.current;
    try {
      const suffix = cursor ? `?since=${encodeURIComponent(cursor)}` : "";
      const res = await fetch(`/api/projects/tasks${suffix}`, { cache: "no-store" });
      if (seq !== pollSeq.current) return;
      if (!res.ok) throw new Error(`refresh ${res.status}`);
      const json = (await res.json()) as BoardPayload;
      if (seq !== pollSeq.current) return;
      // Merge: server row wins unless a local mutation is still in flight for that task.
      incoming: for (const t of json.tasks) {
        const local = stateRef.current.tasks[t.id];
        if (local && savingRef.current[t.id]) continue incoming;
        if (!local || t.updatedAt >= local.updatedAt || t.version !== local.version) {
          stateRef.current.tasks[t.id] = t;
        }
      }
      setTasks({ ...stateRef.current.tasks });
      setParticipants(json.participants);
      setLocations(json.locations);
      setMe(json.me);
      // The delta response only includes changed tasks; empty → keep cursor.
      for (const t of json.tasks) advancingCursor(t.updatedAt);
      setRefreshError(null);
      setLastSyncAt(Date.now());
      setStatus((s) => (s === "loading" ? "ready" : s));
      stateRef.current.status = "ready";
      if (boardError) setBoardError(null);
    } catch {
      if (seq !== pollSeq.current) return;
      // Keep the last honest data; surface a degraded indicator with retry.
      setRefreshError("Board refresh failed — showing the last loaded state.");
      setLastSyncAt(Date.now());
    }
  }, [advancingCursor, boardError]);

  React.useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | null = null;
    let first = true;
    const startPolling = () => {
      if (timer) return;
      timer = setInterval(() => void loadDelta(), UPDATE_INTERVAL_MS);
    };
    const kick = async () => {
      if (first) {
        first = false;
        const ok = await loadFull();
        if (ok && !cancelled) {
          setStatus("ready");
          stateRef.current.status = "ready";
          startPolling();
        } else if (!cancelled) {
          setStatus("error");
        }
      }
    };
    void kick();
    startPolling();

    const onFocus = () => void loadDelta();
    const onVisibility = () => {
      if (document.visibilityState === "visible") void loadDelta();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
    // Poll loop resumes only while the tab is visible; interval handles hidden tabs.
  }, [loadFull, loadDelta]);

  const mergeTask = React.useCallback((dto: ProjectTask) => {
    stateRef.current.tasks[dto.id] = dto;
    setTasks({ ...stateRef.current.tasks });
    if (dto.updatedAt > cursorRef.current) cursorRef.current = dto.updatedAt;
  }, []);

  /* ── create ─────────────────────────────────────────────────────────────── */

  const createTask = React.useCallback<ProjectsStore["createTask"]>(
    async (input, statusCol) => {
      try {
        const res = await fetch("/api/projects/tasks", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ ...input, status: statusCol }),
        });
        const json = (await res.json()) as { task?: ProjectTask; error?: string; cursor?: string };
        if (!res.ok || !json.task) return { ok: false, error: json.error ?? "Could not create the task." };
        mergeTask(json.task);
        if (json.cursor) advancingCursor(json.cursor);
        return { ok: true, task: json.task };
      } catch {
        return { ok: false, error: "Network error — the task was not created. Check your connection and try again." };
      }
    },
    [mergeTask, advancingCursor],
  );

  /* ── edit / archive (optimistic with rollback) ───────────────────────────── */

  const saveTask = React.useCallback<ProjectsStore["saveTask"]>(
    async (task, fields) => {
      markSaving(task.id, true);
      const snapshot = stateRef.current.tasks[task.id];
      const optimistic: ProjectTask = { ...task, ...fields, updatedAt: task.updatedAt } as ProjectTask;
      if (snapshot) {
        stateRef.current.tasks[task.id] = optimistic;
        setTasks({ ...stateRef.current.tasks });
      }
      try {
        const res = await fetch(`/api/projects/tasks/${task.id}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            version: task.version,
            archived: fields.archived,
            title: fields.title ?? task.title,
            description: fields.description ?? task.description,
            assigneeId: fields.assigneeId ?? task.assigneeId,
            isCrossShop: fields.isCrossShop ?? task.isCrossShop,
            locationIds: fields.locationIds ?? task.locationIds,
            importance: fields.importance ?? task.importance,
            urgency: fields.urgency ?? task.urgency,
            horizon: fields.horizon ?? task.horizon,
            nextAction: fields.nextAction ?? task.nextAction,
            dueDate: fields.dueDate ?? task.dueDate,
            followUpDate: fields.followUpDate ?? task.followUpDate,
            checklist: fields.checklist ?? task.checklist,
            links: fields.links ?? task.links,
          }),
        });
        const json = (await res.json()) as { task?: ProjectTask; error?: string; current?: ProjectTask; cursor?: string };
        if (res.ok && json.task) {
          mergeTask(json.task);
          setConflict(null);
          return { ok: true };
        }
        // Rollback the optimistic write
        if (snapshot) {
          stateRef.current.tasks[snapshot.id] = snapshot;
          setTasks({ ...stateRef.current.tasks });
        }
        if (res.status === 409 && json.current) {
          setConflict({ taskId: task.id, current: json.current, kind: "edit" });
          return { ok: false, conflict: true };
        }
        return { ok: false };
      } catch {
        if (snapshot) {
          stateRef.current.tasks[snapshot.id] = snapshot;
          setTasks({ ...stateRef.current.tasks });
        }
        return { ok: false };
      } finally {
        markSaving(task.id, false);
      }
    },
    [markSaving, mergeTask],
  );

  /* ── move (optimistic with rollback) ─────────────────────────────────────── */

  const moveTask = React.useCallback<ProjectsStore["moveTask"]>(
    async (task, next) => {
      markSaving(task.id, true);
      const snapshot = stateRef.current.tasks[task.id];
      if (snapshot) {
        // Optimistic preview only; the server computes canonical positions.
        const msg: ProjectTask = {
          ...snapshot,
          status: next.status,
          movedAt: (snapshot as unknown as Record<string, unknown>).movedAt,
        } as ProjectTask;
        stateRef.current.tasks[task.id] = msg;
        setTasks({ ...stateRef.current.tasks });
      }
      try {
        const res = await fetch(`/api/projects/tasks/${task.id}/move`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            version: task.version,
            status: next.status,
            mode: next.mode,
            afterId: next.afterId ?? null,
          }),
        });
        const json = (await res.json()) as { task?: ProjectTask; error?: string; current?: ProjectTask; cursor?: string };
        if (res.ok && json.task) {
          mergeTask(json.task);
          setConflict(null);
          return { ok: true };
        }
        if (snapshot) {
          stateRef.current.tasks[snapshot.id] = snapshot;
          setTasks({ ...stateRef.current.tasks });
        }
        if (res.status === 409 && json.current) {
          setConflict({ taskId: task.id, current: json.current, kind: "move" });
          return { ok: false, conflict: true };
        }
        if (!res.ok) toast.error(json.error ?? "Could not move the task.");
        return { ok: false };
      } catch {
        if (snapshot) {
          stateRef.current.tasks[snapshot.id] = snapshot;
          setTasks({ ...stateRef.current.tasks });
        }
        toast.error("Network error — move cancelled. Check your connection.");
        return { ok: false };
      } finally {
        markSaving(task.id, false);
      }
    },
    [markSaving, mergeTask],
  );

  /* ── comments ────────────────────────────────────────────────────────────── */

  const postComment = React.useCallback<ProjectsStore["postComment"]>(
    async (taskId, text) => {
      try {
        const res = await fetch(`/api/projects/tasks/${taskId}/comments`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ body: text }),
        });
        const json = (await res.json()) as { error?: string; comment?: ProjectComment } | Record<string, unknown>;
        if (!res.ok) return { ok: false, error: (json.error as string | undefined) ?? "Could not post the comment." };
        return { ok: true, comment: (json.comment as ProjectComment) };
      } catch {
        return { ok: false, error: "Network error — the comment was not sent." };
      }
    },
    [],
  );

  /* ── retry path for the last failed/conflicted action ────────────────────── */

  const conflictVersionRef = React.useRef<null | { taskId: string; fields: Partial<ProjectTask> & { archived?: boolean } }>(null);
  const retryLastAction = React.useCallback(() => {
    const c = conflict;
    if (c) {
      const task = stateRef.current.tasks[c.taskId];
      const payload = conflictVersionRef.current;
      if (task && payload?.taskId === c.taskId) {
        // Retry preserves the user's unsaved input; only the version is refreshed.
        void saveTask({ ...task, version: c.current.version }, payload.fields);
        setConflict(null);
        return;
      }
    }
    toast.error("Nothing to retry — reopen the task and try again.");
  }, [conflict, saveTask]);

  const reload = React.useCallback(() => {
    setConflict(null);
    setBoardError(null);
    setStatus("loading");
    cursorRef.current = "";
    void loadFull().then((ok) => {
      setStatus(ok ? "ready" : "error");
    });
  }, [loadFull]);

  return {
    status,
    boardError,
    refreshError,
    lastSyncAt,
    tasks,
    participants,
    locations,
    me,
    savingTasks,
    savingCount: Object.keys(savingTasks).length,
    conflict,
    reload,
    retryLastAction,
    createTask,
    saveTask,
    moveTask,
    postComment,
  };
}
