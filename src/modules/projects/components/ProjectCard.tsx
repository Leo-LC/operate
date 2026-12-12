"use client";

import * as React from "react";
import { useDraggable, useDroppable } from "@dnd-kit/core";
import { MoreHorizontalIcon } from "lucide-react";
import type { ProjectCard as ProjectCardModel, ProjectStatus } from "../types";
import { PROJECT_STATUSES, STATUS_LABELS } from "../types";
import { formatRelative } from "../lib/relative-time";
import styles from "../projects.module.css";

/* ── Presentational content (shared by the live card and the drag ghost) ──── */

function initials(name: string | null): string {
  const source = (name ?? "?").trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 1).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export function CardContent({ card, meId }: { card: ProjectCardModel; meId: string | null }) {
  const mine = card.carrierId !== null && card.carrierId === meId;

  return (
    <>
      <div className={styles.cardTop}>
        <span className={styles.cardTitle}>{card.title}</span>
      </div>
      {card.carrierId !== null && (
        <span className={styles.cardCarrier} data-mine={mine || undefined}>
          <span className={styles.cardInitial}>{initials(card.carrierName)}</span>
          <span className={styles.cardCarrierName}>
            {mine ? "Toi" : card.carrierName ?? "Porté"}
          </span>
        </span>
      )}
      <div className={styles.cardMeta}>
        <span className={styles.metaSpacer}>{formatRelative(card.updatedAt)}</span>
      </div>
    </>
  );
}

/* ── Card menu (the keyboard-friendly alternative to drag & drop) ────────── */

export interface CardMenuActions {
  onOpen: (card: ProjectCardModel) => void;
  onTake: (card: ProjectCardModel) => void;
  onRelease: (card: ProjectCardModel) => void;
  onMove: (card: ProjectCardModel, status: ProjectStatus) => void;
}

function MenuButton({
  label,
  onClick,
  disabled,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      style={{
        border: "none",
        background: "transparent",
        textAlign: "left",
        padding: "6px 9px",
        borderRadius: 6,
        fontSize: 12.5,
        color: disabled ? "var(--ui-fg-4)" : "var(--ui-fg-1)",
        cursor: disabled ? "default" : "pointer",
      }}
    >
      {label}
    </button>
  );
}

function CardMenu({
  card,
  meId,
  actions,
}: {
  card: ProjectCardModel;
  meId: string | null;
  actions: CardMenuActions;
}) {
  const [open, setOpen] = React.useState(false);
  const ref = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} style={{ position: "absolute", top: 5, right: 5, zIndex: 5 }}>
      <button
        type="button"
        className={styles.fileAction}
        aria-label={`Actions pour « ${card.title} »`}
        aria-expanded={open}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          setOpen((v) => !v);
        }}
        style={{ background: "var(--ui-panel)" }}
      >
        <MoreHorizontalIcon size={14} />
      </button>
      {open && (
        <div
          role="menu"
          aria-label={`Actions pour « ${card.title} »`}
          style={{
            position: "absolute",
            top: 27,
            right: 0,
            minWidth: 195,
            background: "var(--ui-panel)",
            border: "1px solid var(--ui-line)",
            borderRadius: 8,
            boxShadow: "0 10px 24px -14px rgba(25,29,27,.35)",
            padding: 4,
            display: "flex",
            flexDirection: "column",
          }}
        >
          {card.carrierId !== null && card.carrierId === meId ? (
            <MenuButton
              label="Lâcher ce projet"
              onClick={() => {
                setOpen(false);
                actions.onRelease(card);
              }}
            />
          ) : (
            <MenuButton
              label="Je prends ce projet"
              onClick={() => {
                setOpen(false);
                actions.onTake(card);
              }}
            />
          )}
          {PROJECT_STATUSES.map((status) => (
            <MenuButton
              key={status}
              label={`Déplacer vers « ${STATUS_LABELS[status]} »`}
              disabled={card.status === status}
              onClick={() => {
                setOpen(false);
                actions.onMove(card, status);
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/* ── Live card: draggable, droppable (insert-after target), opens the peek ── */

export interface ProjectCardProps extends CardMenuActions {
  card: ProjectCardModel;
  meId: string | null;
}

export function ProjectCard({
  card,
  meId,
  onOpen,
  onTake,
  onRelease,
  onMove,
}: ProjectCardProps) {
  const drag = useDraggable({
    id: card.id,
    data: { type: "card", status: card.status },
  });
  // Cards are drop targets too: landing on a card inserts after it.
  const drop = useDroppable({
    id: card.id,
    data: { type: "card", status: card.status },
  });

  const actions: CardMenuActions = { onOpen, onTake, onRelease, onMove };

  const setRefs = (node: HTMLDivElement | null) => {
    drag.setNodeRef(node);
    drop.setNodeRef(node);
  };

  return (
    <div ref={setRefs} style={{ position: "relative" }}>
      <div
        {...drag.attributes}
        {...drag.listeners}
        tabIndex={-1}
        role={undefined}
        aria-roledescription={undefined}
        style={{ touchAction: "manipulation" }}
        data-dragging={drag.isDragging || undefined}
        className={drag.isDragging ? styles.cardDragging : undefined}
      >
        <div
          role="button"
          tabIndex={0}
          className={styles.card}
          data-done={card.status === "done" || undefined}
          data-paused={card.status === "paused" || undefined}
          aria-label={`Ouvrir le projet « ${card.title} »`}
          onClick={() => onOpen(card)}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              onOpen(card);
            }
          }}
        >
          <CardContent card={card} meId={meId} />
        </div>
      </div>
      <CardMenu card={card} meId={meId} actions={actions} />
    </div>
  );
}

/* ── Drag ghost shown in the overlay ─────────────────────────────────────── */

export function CardGhost({ card, meId }: { card: ProjectCardModel; meId: string | null }) {
  return (
    <div className={`${styles.card} ${styles.cardGhost}`} data-ghost="true">
      <CardContent card={card} meId={meId} />
    </div>
  );
}
