"use client";

import * as React from "react";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import dynamic from "next/dynamic";
import { PencilIcon, RotateCcwIcon, Trash2Icon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { CardDetailStore } from "../lib/useCardDetail";
import type { ProjectParticipant, ProjectStatus } from "../types";
import { PROJECT_STATUSES, STATUS_LABELS } from "../types";
import { formatRelative } from "../lib/relative-time";
import styles from "../projects.module.css";

/**
 * Project peek — the Notion-style centered detail surface. The board stays
 * visible behind it; Escape or the backdrop closes. Body is one free-form
 * canvas document (BlockNote, client-only so the board page stays light).
 */

const ProjectCanvas = dynamic(() => import("./ProjectCanvas"), {
  ssr: false,
  loading: () => <PeekSkeleton />,
});

export interface ProjectPeekProps {
  store: CardDetailStore;
  meId: string | null;
  participants: ProjectParticipant[];
  onClose: () => void;
  onDeleted: () => void;
}

export function ProjectPeek({ store, meId, participants, onClose, onDeleted }: ProjectPeekProps) {
  const open = store.status !== "idle";
  const detail = store.detail;
  const card = detail?.card ?? null;

  const [titleDraft, setTitleDraft] = React.useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = React.useState(false);

  // Sync the editable title when another card opens.
  React.useEffect(() => {
    setTitleDraft(null);
    setConfirmDelete(false);
  }, [card?.id]);

  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop
          className="fixed inset-0 z-50 transition-opacity data-ending-style:opacity-0 data-starting-style:opacity-0"
          style={{
            background: "var(--overlay)",
            backdropFilter: "blur(2px)",
            transitionDuration: "var(--dur-2, 150ms)",
          }}
        />
        <DialogPrimitive.Popup
          className="proj-portal fixed inset-0 z-50 m-auto flex max-h-[90vh] w-full flex-col data-ending-style:opacity-0 data-ending-style:scale-95 data-starting-style:opacity-0 data-starting-style:scale-95"
          style={{
            maxWidth: "min(760px, 92vw)",
            background: "var(--ui-panel)",
            border: "1px solid var(--ui-line)",
            borderRadius: 10,
            boxShadow: "var(--ui-shadow-raised)",
            transitionDuration: "var(--dur-2, 150ms)",
            transitionTimingFunction: "var(--ease, ease-out)",
          }}
        >
          {/* ── Header ── */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 2,
              borderBottom: "1px solid var(--ui-line)",
              padding: "14px 18px 12px",
              flexShrink: 0,
            }}
          >
            <div className={styles.peekHead}>
              {titleDraft !== null ? (
                <form
                  style={{ flex: 1, display: "flex", gap: 8, alignItems: "center" }}
                  onSubmit={(event) => {
                    event.preventDefault();
                    const next = titleDraft.trim();
                    if (card && next.length > 0 && next !== card.title) {
                      void store.patchCard(card, { title: next });
                    }
                    setTitleDraft(null);
                  }}
                >
                  <input
                    className={styles.peekTitleEdit}
                    value={titleDraft}
                    maxLength={200}
                    autoFocus
                    onChange={(event) => setTitleDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Escape") setTitleDraft(null);
                    }}
                    aria-label="Nouveau titre du projet"
                  />
                  <Button type="submit" size="sm" disabled={store.busy}>
                    Enregistrer
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setTitleDraft(null)}>
                    Annuler
                  </Button>
                </form>
              ) : (
                <>
                  <DialogPrimitive.Title className={styles.peekTitle}>
                    {card?.title ?? "Projet"}
                  </DialogPrimitive.Title>
                  {card && (
                    <button
                      type="button"
                      className={styles.peekTitleButton}
                      aria-label="Renommer le projet"
                      onClick={() => setTitleDraft(card.title)}
                    >
                      <PencilIcon size={14} />
                    </button>
                  )}
                </>
              )}
              <DialogPrimitive.Close
                className={styles.peekTitleButton}
                aria-label="Fermer"
                style={{ border: "none", background: "transparent", cursor: "pointer" }}
              >
                <XIcon size={16} />
              </DialogPrimitive.Close>
            </div>
            {card && (
              <p className={styles.peekCreated}>
                Créé par {card.createdByName ?? "un participant"} ·{" "}
                {formatRelative(card.createdAt)} · modifié {formatRelative(card.updatedAt)}
              </p>
            )}
          </div>

          {/* ── Body ── */}
          <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "16px 18px" }}>
            {store.status === "loading" && <PeekSkeleton />}
            {store.status === "error" && (
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: 10,
                  padding: "40px 20px",
                }}
              >
                <p style={{ margin: 0, fontSize: 13, color: "var(--ui-fg-2)" }}>{store.error}</p>
                {store.errorId && (
                  <Button variant="secondary" size="sm" onClick={() => void store.open(store.errorId!)}>
                    <RotateCcwIcon size={13} /> Réessayer
                  </Button>
                )}
              </div>
            )}
            {store.status === "ready" && card && detail && (
              <>
                {/* Status + carrier */}
                <div className={styles.peekControls}>
                  <div className={styles.peekControlGroup}>
                    <span className={styles.peekControlLabel}>Statut</span>
                    <span className={styles.statusChips} role="group" aria-label="Statut du projet">
                      {PROJECT_STATUSES.map((status: ProjectStatus) => (
                        <button
                          key={status}
                          type="button"
                          className={styles.statusChip}
                          aria-pressed={card.status === status}
                          disabled={store.busy || card.status === status}
                          onClick={() => void store.patchCard(card, { status })}
                        >
                          {STATUS_LABELS[status]}
                        </button>
                      ))}
                    </span>
                  </div>
                  <div className={styles.peekControlGroup}>
                    <span className={styles.peekControlLabel}>Porté par</span>
                    <span className={styles.statusChips} role="group" aria-label="Porteur du projet">
                      {participants.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          className={styles.statusChip}
                          aria-pressed={card.carrierId === p.id}
                          disabled={store.busy || card.carrierId === p.id}
                          onClick={() => void store.patchCard(card, { carrierId: p.id })}
                        >
                          {p.id === meId ? "Toi" : p.name ?? p.email}
                        </button>
                      ))}
                      <button
                        type="button"
                        className={styles.statusChip}
                        aria-pressed={card.carrierId === null}
                        disabled={store.busy || card.carrierId === null}
                        onClick={() => void store.patchCard(card, { carrierId: null })}
                      >
                        Personne
                      </button>
                    </span>
                  </div>
                </div>

                {/* Free-form canvas — one Notion-style page per project */}
                <ProjectCanvas
                  store={store}
                  cardId={card.id}
                  initialContent={detail.content}
                />

                {/* Footer: delete */}
                <div className={styles.peekFooter}>
                  <span style={{ fontSize: 12, color: "var(--ui-fg-4)" }}>
                    Visible uniquement par vous deux.
                  </span>
                  {confirmDelete ? (
                    <span className={styles.deleteConfirm}>
                      Supprimer définitivement « {card.title} » ?
                      <Button
                        variant="destructive"
                        size="sm"
                        disabled={store.busy}
                        onClick={() => {
                          onDeleted();
                        }}
                      >
                        Oui, supprimer
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
                        Annuler
                      </Button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      style={{
                        border: "none",
                        background: "transparent",
                        color: "var(--ui-fg-4)",
                        fontSize: 12,
                        cursor: "pointer",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 5,
                        padding: "4px 6px",
                        borderRadius: 6,
                      }}
                      onMouseEnter={(event) => {
                        event.currentTarget.style.color = "var(--ui-negative)";
                      }}
                      onMouseLeave={(event) => {
                        event.currentTarget.style.color = "var(--ui-fg-4)";
                      }}
                      onClick={() => setConfirmDelete(true)}
                    >
                      <Trash2Icon size={12} /> Supprimer le projet
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function PeekSkeleton() {
  const line = (width: string, height = 12) => (
    <div
      style={{
        width,
        height,
        borderRadius: 6,
        background: "var(--ui-skeleton)",
        marginBottom: 8,
      }}
    />
  );
  return (
    <div aria-hidden style={{ padding: "4px 2px" }}>
      {line("40%", 24)}
      {line("70%")}
      {line("55%")}
      {line("88%", 44)}
      {line("30%", 20)}
      {line("64%", 44)}
    </div>
  );
}
