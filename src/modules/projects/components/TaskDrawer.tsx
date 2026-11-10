"use client";

import * as React from "react";
import {
  ArchiveIcon,
  HistoryIcon,
  InboxIcon,
  LinkIcon,
  LoaderIcon,
  MessageSquareIcon,
  PlusIcon,
  RotateCcwIcon,
  SaveIcon,
  Trash2Icon,
} from "lucide-react";
import { toast } from "sonner";
import { Drawer } from "@/components/ui/drawer";
import { Button } from "@/components/ui/button";
import { SingleDatePicker } from "@/components/ui/filters/SingleDatePicker";
import type {
  ProjectActivityEntry,
  ProjectStatus,
  ProjectTask,
  ProjectLevel,
  ProjectHorizon,
  ProjectLocation,
  ProjectParticipant,
  TaskChecklistItem,
  TaskLinkItem,
} from "../types";
import { LEVEL_LABELS, HORIZON_LABELS, STATUS_LABELS, PROJECT_LEVELS, PROJECT_HORIZONS } from "../types";
import styles from "../projects.module.css";
import { activitySentence, MAX_CHECKLIST_ITEMS, MAX_LINK_ITEMS } from "../lib/adapter";

/* ── Comments + history (fetched only when the drawer opens) ─────────────── */

interface TaskDetail {
  loading: boolean;
  error: string | null;
  comments: Array<{ id: string; body: string; authorName: string | null; createdAt: string }>;
}

function useTaskDetail(taskId: string, open: boolean): {
  detail: TaskDetail;
  refetch: () => void;
  activity: ProjectActivityEntry[];
} {
  const [detail, setDetail] = React.useState<TaskDetail>({
    loading: true,
    error: null,
    comments: [],
  });
  const [activity, setActivity] = React.useState<ProjectActivityEntry[]>([]);
  const seq = React.useRef(0);

  const load = React.useCallback(() => {
    if (!open || !taskId) return;
    const mySeq = ++seq.current;
    setDetail((s) => ({ ...s, loading: true, error: null }));
    void (async () => {
      try {
        const res = await fetch(`/api/projects/tasks/${taskId}/detail`, { cache: "no-store" });
        if (mySeq !== seq.current) return;
        if (!res.ok) throw new Error(`Load failed (${res.status})`);
        const json = (await res.json()) as {
          comments?: TaskDetail["comments"];
          activity?: ProjectActivityEntry[];
        };
        setDetail({ loading: false, error: null, comments: json.comments ?? [] });
        setActivity(json.activity ?? []);
      } catch (e) {
        if (mySeq !== seq.current) return;
        setDetail({
          loading: false,
          error: e instanceof Error ? e.message : String(e),
          comments: [],
        });
        setActivity([]);
      }
    })();
  }, [open, taskId]);

  React.useEffect(() => {
    void load();
  }, [load]);

  return { detail, refetch: load, activity };
}

/* ── Time helpers ────────────────────────────────────────────────────────── */

const fmtTime = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Bangkok",
});
const fmtRel = new Intl.RelativeTimeFormat("en", { style: "short" });

function relTime(iso: string): string {
  const ms = new Date(iso).getTime() - Date.now();
  const days = Math.round(ms / 86_400_000);
  if (Math.abs(days) > 3) return fmtTime.format(new Date(iso)) ?? iso;
  if (Math.abs(ms) < 60_000) return "just now";
  const hours = Math.round(ms / 3_600_000);
  if (Math.abs(hours) > 2) return fmtRel.format(hours, "hours");
  const mins = Math.round(ms / 60_000);
  return fmtRel.format(mins, "minutes");
}

/* ── Building blocks ──────────────────────────────────────────────────────── */

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className={styles["proj-field"]}>
      <span className={styles["proj-field-label"]}>{label}</span>
      {children}
    </div>
  );
}

function Scale({
  options,
  labels,
  value,
  onChange,
  ariaLabel,
  danger,
}: {
  options: readonly string[];
  labels: Record<string, string>;
  value: string;
  onChange: (v: string) => void;
  ariaLabel: string;
  danger?: boolean;
}) {
  return (
    <div
      className={styles["proj-scale"]}
      data-intensity={danger && value === "high" ? "high" : undefined}
      role="radiogroup"
      aria-label={ariaLabel}
    >
      {options.map((o) => (
        <button
          key={o}
          type="button"
          role="radio"
          aria-checked={value === o}
          data-active={value === o ? "true" : undefined}
          onClick={() => onChange(o)}
        >
          {labels[o] ?? o}
        </button>
      ))}
    </div>
  );
}

/* ── Draft model ─────────────────────────────────────────────────────────── */

export interface TaskDraft {
  title: string;
  description: string;
  assigneeId: string | null;
  isCrossShop: boolean;
  locationIds: string[];
  importance: ProjectLevel;
  urgency: ProjectLevel;
  horizon: ProjectHorizon;
  nextAction: string;
  dueDate: string;
  followUpDate: string;
  checklist: TaskChecklistItem[];
  links: TaskLinkItem[];
}

export function draftFromTask(task: ProjectTask): TaskDraft {
  return {
    title: task.title,
    description: task.description,
    assigneeId: task.assigneeId,
    isCrossShop: task.isCrossShop,
    locationIds: [...task.locationIds],
    importance: task.importance,
    urgency: task.urgency,
    horizon: task.horizon,
    nextAction: task.nextAction,
    dueDate: task.dueDate ?? "",
    followUpDate: task.followUpDate ?? "",
    checklist: task.checklist.map((c) => ({ ...c })),
    links: task.links.map((l) => ({ ...l })),
  };
}

export function emptyDraft(): TaskDraft {
  return {
    title: "",
    description: "",
    assigneeId: null,
    isCrossShop: false,
    locationIds: [],
    importance: "medium",
    urgency: "medium",
    horizon: "later",
    nextAction: "",
    dueDate: "",
    followUpDate: "",
    checklist: [],
    links: [],
  };
}

/* ── Drawer ──────────────────────────────────────────────────────────────── */

export interface TaskDrawerProps {
  mode: "create" | "edit";
  open: boolean;
  task?: ProjectTask | null;
  /** Column preset when opening the create drawer from a column's "New task". */
  initialStatus?: ProjectStatus;
  /** Server state after a conflict — "load theirs" applies these to the form. */
  conflictCurrent?: ProjectTask | null;
  participants: ProjectParticipant[];
  locations: ProjectLocation[];
  meId: string;
  saving: boolean;
  conflict: boolean;
  onClose: () => void;
  onCreateDraft: (draft: TaskDraft, status: ProjectStatus) => void;
  onSaveDraft: (draft: TaskDraft, options: { archived?: boolean }) => void;
  onLoadConflict: () => void;
  onRetryConflict: () => void;
  postComment: (text: string) => Promise<{ ok: boolean; error?: string; comment?: TaskDetail["comments"][number] }>;
}

export function TaskDrawer({
  mode,
  open,
  task,
  initialStatus,
  conflictCurrent,
  participants,
  locations,
  meId,
  saving,
  conflict,
  onClose,
  onCreateDraft,
  onSaveDraft,
  onLoadConflict,
  onRetryConflict,
  postComment,
}: TaskDrawerProps) {
  const taskId = task?.id ?? "";
  const isEdit = mode === "edit" && !!task;
  const { detail, refetch, activity } = useTaskDetail(taskId, open && isEdit);
  // Optimistically appended comments (authoritative on next open).
  const [extraComments, setExtraComments] = React.useState<TaskDetail["comments"]>([]);

  const [draft, setDraft] = React.useState<TaskDraft>(() => (task && isEdit ? draftFromTask(task) : emptyDraft()));
  const [createStatus, setCreateStatus] = React.useState<ProjectStatus>("ideas");
  const [commentText, setCommentText] = React.useState("");
  const [commentPosting, setCommentPosting] = React.useState(false);

  React.useEffect(() => {
    if (open) {
      setDraft(task && isEdit ? draftFromTask(task) : emptyDraft());
      setCreateStatus(task?.status ?? initialStatus ?? "ideas");
      setCommentText("");
      setExtraComments([]);
    }
    // Re-sync when the drawer opens/closes or the task identity changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, taskId, mode]);

  const set = React.useCallback(<K extends keyof TaskDraft>(key: K, value: TaskDraft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
  }, []);

  // "Load the version on record": adopt the server state into the form.
  React.useEffect(() => {
    if (conflict && conflictCurrent) {
      setDraft(draftFromTask(conflictCurrent));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conflict, conflictCurrent?.id, conflictCurrent?.version]);

  const titleRef = React.useRef<HTMLInputElement | null>(null);
  React.useEffect(() => {
    if (open) {
      const t = window.setTimeout(() => titleRef.current?.focus(), 240);
      return () => window.clearTimeout(t);
    }
  }, [open, taskId]);

  const shownComments = React.useMemo(() => {
    const seen = new Set<string>();
    const merged: TaskDetail["comments"] = [];
    for (const c of [...extraComments, ...detail.comments]) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      merged.push(c);
    }
    return merged;
  }, [detail.comments, extraComments]);

  const submit = React.useCallback(() => {
    if (mode === "create") {
      onCreateDraft(draft, createStatus);
      return;
    }
    if (!task) return;
    onSaveDraft(draft, {});
  }, [createStatus, draft, mode, onCreateDraft, onSaveDraft, task]);

  const toggleLocation = (id: string) => {
    if (draft.isCrossShop) return;
    set(
      "locationIds",
      draft.locationIds.includes(id)
        ? draft.locationIds.filter((x) => x !== id)
        : [...draft.locationIds, id],
    );
  };

  const sendComment = React.useCallback(
    async (text: string) => {
      if (!isEdit || !text || commentPosting) return;
      setCommentPosting(true);
      const res = await postComment(text);
      setCommentPosting(false);
      if (res.ok) {
        setCommentText("");
        if (res.comment) {
          setExtraComments((prev) => [...prev, res.comment as TaskDetail["comments"][number]]);
        } else {
          refetch();
        }
      } else {
        toast.error(res.error ?? "Could not post the comment.");
      }
    },
    [commentPosting, isEdit, postComment, refetch],
  );

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width={520}
      contentClassName={`${styles["proj-drawer"]} proj-portal`}
      title={isEdit ? (task?.archivedAt ? `${STATUS_LABELS[task.status]} · Archived` : STATUS_LABELS[task?.status ?? "ideas"]) : "New task"}
      description={
        isEdit && task
          ? `Last updated ${relTime(task.updatedAt)} by ${task.updatedByName ?? "someone"}.`
          : "A task can cover one or several shops, or be explicitly cross-shop."
      }
      footer={
        <div className={styles["proj-drawerfoot"]}>
          {isEdit && task ? (
            <Button
              variant="ghost"
              size="md"
              disabled={saving || conflict}
              onClick={() => {
                // Archive here is a state change, not a destructive action.
                if (task.archivedAt) {
                  onSaveDraft(draft, { archived: false });
                  toast.success("Restoring task…");
                } else {
                  onSaveDraft(draft, { archived: true });
                  toast.success("Archiving task…");
                }
                onClose();
              }}
            >
              {task.archivedAt ? <RotateCcwIcon size={14} /> : <ArchiveIcon size={14} />}
              {task.archivedAt ? "Restore" : "Archive"}
            </Button>
          ) : (
            <span />
          )}
          <div style={{ display: "flex", gap: 6 }}>
            <Button variant="secondary" size="md" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="md"
              onClick={submit}
              disabled={saving || (draft.title.trim().length === 0)}
            >
              {saving ? <LoaderIcon size={14} className={styles["proj-spin"]} /> : isEdit ? <SaveIcon size={14} /> : <PlusIcon size={14} />}
              {isEdit ? "Save" : "Create"}
            </Button>
          </div>
        </div>
      }
    >
      <div className={styles["proj-drawer-body"]}>
        <Field label="Title">
          <input
            ref={titleRef}
            className={styles["proj-input"]}
            value={draft.title}
            placeholder="Short, clear title"
            onChange={(e) => set("title", e.target.value)}
            maxLength={240}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (draft.title.trim()) submit();
              }
            }}
          />
        </Field>

        <Field label="Description">
          <textarea
            className={styles["proj-textarea"]}
            value={draft.description}
            rows={3}
            placeholder="Plain text — line breaks are kept"
            onChange={(e) => set("description", e.target.value)}
          />
        </Field>

        <div className={styles["proj-fieldrow"]}>
          <Field label="Assignee">
            <select
              className={styles["proj-input"]}
              value={draft.assigneeId ?? ""}
              onChange={(e) => set("assigneeId", e.target.value || null)}
              aria-label="Accountable participant"
            >
              <option value="">Unassigned</option>
              {participants.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.id === meId ? `${p.name ?? p.email} — me` : (p.name ?? p.email)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Horizon">
            <Scale
              options={PROJECT_HORIZONS}
              labels={HORIZON_LABELS as unknown as Record<string, string>}
              value={draft.horizon}
              onChange={(v) => set("horizon", v as ProjectHorizon)}
              ariaLabel="Horizon"
            />
          </Field>
        </div>

        <div className={styles["proj-fieldrow"]}>
          <Field label="Importance">
            <Scale
              options={PROJECT_LEVELS}
              labels={LEVEL_LABELS as unknown as Record<string, string>}
              value={draft.importance}
              onChange={(v) => set("importance", v as ProjectLevel)}
              ariaLabel="Importance"
            />
          </Field>
          <Field label="Urgency">
            <Scale
              options={PROJECT_LEVELS}
              labels={LEVEL_LABELS as unknown as Record<string, string>}
              value={draft.urgency}
              onChange={(v) => set("urgency", v as ProjectLevel)}
              ariaLabel="Urgency"
            />
          </Field>
        </div>

        <Field label="Scope">
          <div className={styles["proj-scopeshops"]}>
            <button
              type="button"
              className={styles["proj-pill"]}
              data-active={draft.isCrossShop ? "true" : undefined}
              onClick={() => {
                const next = !draft.isCrossShop;
                set("isCrossShop", next);
                if (next) set("locationIds", []);
              }}
              aria-pressed={draft.isCrossShop}
            >
              Cross-shop
            </button>
            {locations.map((location) => {
              const active = draft.locationIds.includes(location.id);
              return (
                <button
                  key={location.id}
                  type="button"
                  className={styles["proj-pill"]}
                  data-active={active ? "true" : undefined}
                  aria-pressed={active}
                  disabled={draft.isCrossShop}
                  onClick={() => toggleLocation(location.id)}
                >
                  {location.name}
                </button>
              );
            })}
          </div>
        </Field>

        <Field label="Next action">
          <input
            className={styles["proj-input"]}
            value={draft.nextAction}
            placeholder="The next concrete step"
            onChange={(e) => set("nextAction", e.target.value)}
            maxLength={2000}
          />
        </Field>

        <div className={styles["proj-fieldrow"]}>
          <Field label="Due date">
            <SingleDatePicker
              value={draft.dueDate}
              onChange={(v) => set("dueDate", v)}
              popoverClassName="proj-portal"
              placeholder="Delivery deadline"
            />
          </Field>
          <Field label="Follow-up date">
            <SingleDatePicker
              value={draft.followUpDate}
              onChange={(v) => set("followUpDate", v)}
              popoverClassName="proj-portal"
              placeholder="Chase on"
            />
          </Field>
        </div>

        <Field
          label={
            draft.checklist.length > 0
              ? `Checklist · ${draft.checklist.filter((c) => c.done).length}/${draft.checklist.length}`
              : "Checklist"
          }
        >
          <div className={styles["proj-checklist"]}>
            {draft.checklist.map((item, i) => (
              <div key={item.id} className={styles["proj-checkitem"]}>
                <label data-done={item.done ? "true" : undefined}>
                  <input
                    type="checkbox"
                    className={styles["proj-check"]}
                    checked={item.done}
                    onChange={() => {
                      const next = [...draft.checklist];
                      next[i] = { ...item, done: !item.done };
                      set("checklist", next);
                    }}
                  />
                  <span>{item.label}</span>
                </label>
                <button
                  type="button"
                  aria-label={`Remove checklist item "${item.label}"`}
                  className={`${styles["proj-iconbtn"]} ${styles["proj-checkremove"]}`}
                  onClick={() => set("checklist", draft.checklist.filter((x) => x.id !== item.id))}
                >
                  <Trash2Icon size={13} />
                </button>
              </div>
            ))}
            {draft.checklist.length < MAX_CHECKLIST_ITEMS && (
              <MiniAdd
                placeholder="Add checklist item"
                onAdd={(label) =>
                  set("checklist", [...draft.checklist, { id: crypto.randomUUID(), label, done: false }])
                }
              />
            )}
          </div>
        </Field>

        <Field label="Reference links">
          <div className={styles["proj-links"]}>
            <LinkRows
              links={draft.links}
              onRemove={(id) => set("links", draft.links.filter((x) => x.id !== id))}
              onAdd={(label, url) =>
                set("links", [...draft.links, { id: crypto.randomUUID(), label, url }].slice(0, MAX_LINK_ITEMS))
              }
              full={draft.links.length >= MAX_LINK_ITEMS}
            />
          </div>
        </Field>

        {mode === "create" && (
          <Field label="Create in column">
            <Scale
              options={Object.keys(STATUS_LABELS)}
              labels={STATUS_LABELS as unknown as Record<string, string>}
              value={createStatus}
              onChange={(v) => setCreateStatus(v as ProjectStatus)}
              ariaLabel="Starting column"
            />
          </Field>
        )}

        {isEdit && (
          <>
            {conflict && (
              <div className={styles["proj-conflict"]} role="alert">
                <span>
                  Someone saved changes to this task while yours were in flight. Your unsaved notes are kept in this
                  form.
                </span>
                <div className={styles["proj-conflict-actions"]}>
                  <Button variant="secondary" size="sm" onClick={onLoadConflict}>
                    {conflictCurrent ? "Load their version" : "Reload task"}
                  </Button>
                  <Button variant="secondary" size="sm" onClick={onRetryConflict}>
                    Retry with my changes
                  </Button>
                </div>
              </div>
            )}

            <Field label={`Comments${shownComments.length > 0 ? ` (${shownComments.length})` : ""}`}>
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {detail.loading && (
                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <LoaderIcon size={14} className={styles["proj-spin"]} />
                    <span style={{ fontSize: 12, color: "var(--ui-fg-4)" }}>Loading comments and history…</span>
                  </div>
                )}
                {!detail.loading && detail.error && (
                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <span style={{ fontSize: 12.5, color: "var(--ui-negative)" }}>Could not load comments</span>
                    <Button variant="secondary" size="sm" onClick={refetch}>
                      Retry
                    </Button>
                  </div>
                )}
                {!detail.loading && !detail.error && shownComments.length === 0 && (
                  <div style={{ display: "flex", gap: 8, alignItems: "center", color: "var(--ui-fg-4)", fontSize: 12.5 }}>
                    <MessageSquareIcon size={13} /> No comments yet.
                  </div>
                )}
                {shownComments.map((c) => (
                  <div key={c.id} className={styles["proj-comment"]}>
                    <div className={styles["proj-commenthead"]}>
                      <b>{c.authorName ?? "Unknown"}</b> · {relTime(c.createdAt)}
                    </div>
                    <div className={styles["proj-commentbody"]}>{c.body}</div>
                  </div>
                ))}
              </div>
              <textarea
                className={styles["proj-textarea"]}
                style={{ marginTop: 10, minHeight: 52 }}
                rows={2}
                placeholder="Add a comment… (⌘/Ctrl + Enter to post)"
                aria-label="New comment"
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault();
                    void sendComment(e.currentTarget.value.trim());
                  }
                }}
              />
              <div style={{ display: "flex", gap: 6, paddingTop: 6 }}>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={commentPosting || !commentText.trim()}
                  onClick={() => void sendComment(commentText.trim())}
                >
                  {commentPosting ? (
                    <LoaderIcon size={12} className={styles["proj-spin"]} />
                  ) : (
                    <MessageSquareIcon size={12} />
                  )}
                  Post
                </Button>
                {commentText.trim() && (
                  <Button variant="ghost" size="sm" onClick={() => setCommentText("")}>
                    Clear
                  </Button>
                )}
              </div>
            </Field>

            <Field label="History">
              <ul className={styles["proj-history"]}>
                {!detail.loading && detail.error && (
                  <li>
                    <HistoryIcon size={12} /> Could not load history.
                  </li>
                )}
                {!detail.error && activity.length === 0 && !detail.loading && (
                  <li style={{ color: "var(--ui-fg-4)" }}>
                    <InboxIcon size={12} /> No entries yet.
                  </li>
                )}
                {activity.map((entry) => (
                  <li key={entry.id}>
                    <span className={styles["proj-history-dot"]} aria-hidden />
                    <b className={styles["proj-history-actor"]}>{entry.actorName ?? "Unknown"}</b>
                    <span>{activitySentence(entry)}</span>
                    <span className={styles["proj-history-when"]}>{relTime(entry.createdAt)}</span>
                  </li>
                ))}
              </ul>
            </Field>
          </>
        )}
      </div>
    </Drawer>
  );
}

/* ── Inline editor helpers ───────────────────────────────────────────────── */

/** Checklist: one-line add field that turns Enter into a new item. */
function MiniAdd({ placeholder, onAdd }: { placeholder: string; onAdd: (label: string) => void }) {
  const [value, setValue] = React.useState("");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const src = value.trim();
        if (!src) return;
        onAdd(src);
        setValue("");
      }}
    >
      <input
        style={{
          width: "100%",
          border: "none",
          outline: "none",
          background: "transparent",
          fontSize: 12.5,
          color: "var(--ui-fg-1)",
          padding: "5px 6px",
          fontFamily: "inherit",
        }}
        placeholder={placeholder}
        aria-label={placeholder}
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
    </form>
  );
}

/** Simple, accessible link list with an inline add row. */
function LinkRows({
  links,
  onRemove,
  onAdd,
  full,
}: {
  links: TaskLinkItem[];
  onRemove: (id: string) => void;
  onAdd: (label: string, url: string) => void;
  full: boolean;
}) {
  const [label, setLabel] = React.useState("");
  const [url, setUrl] = React.useState("");
  const rows = links.map((l) => (
    <div key={l.id} className={styles["proj-linkrow"]}>
      <LinkIcon size={13} style={{ color: "var(--ui-fg-4)", flexShrink: 0 }} />
      <a href={l.url} target="_blank" rel="noopener noreferrer" title={l.url}>
        {l.label}
      </a>
      <span style={{ marginLeft: "auto", flexShrink: 0 }}>
        <button
          type="button"
          aria-label={`Remove link "${l.label}"`}
          className={`${styles["proj-iconbtn"]} ${styles["proj-checkremove"]}`}
          onClick={() => onRemove(l.id)}
        >
          <Trash2Icon size={13} />
        </button>
      </span>
    </div>
  ));

  const editor = full ? (
    <span style={{ fontSize: 11, color: "var(--ui-fg-4)", padding: "2px 0" }}>
      Link limit reached ({MAX_LINK_ITEMS}).
    </span>
  ) : (
    <div style={{ display: "flex", gap: 6, alignItems: "center", paddingTop: 2 }}>
      <input
        className={styles["proj-input"]}
        style={{ flex: "1 1 116px", fontSize: 12.5, padding: "5px 8px" }}
        placeholder="Name (e.g. Drive folder)"
        aria-label="Link name"
        value={label}
        onChange={(e) => setLabel(e.target.value)}
      />
      <input
        className={styles["proj-input"]}
        style={{ flex: "2 1 180px", fontSize: 12.5, padding: "5px 8px" }}
        placeholder="https://drive.google.com/…"
        aria-label="Link URL"
        type="url"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
      />
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Add link"
        disabled={!label.trim() || !url.trim()}
        onClick={() => {
          onAdd(label.trim(), url.trim());
          setLabel("");
          setUrl("");
        }}
      >
        <PlusIcon size={13} />
      </Button>
    </div>
  );

  return (
    <>
      {rows}
      {editor}
    </>
  );
}
