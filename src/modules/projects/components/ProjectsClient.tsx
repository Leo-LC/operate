"use client";

import * as React from "react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCenter,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import { PlusIcon, RefreshCwIcon, TriangleAlertIcon, WifiOffIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ProjectCard, CardGhost } from "./ProjectCard";
import { ProjectPeek } from "./ProjectPeek";
import { columnCards } from "../lib/board";
import { formatRelative } from "../lib/relative-time";
import { useBoard } from "../lib/useBoard";
import { useCardDetail } from "../lib/useCardDetail";
import { PROJECT_STATUSES, STATUS_LABELS } from "../types";
import type { ProjectCard as ProjectCardModel, ProjectStatus } from "../types";
import styles from "../projects.module.css";

/**
 * Projects — the relay board. Four fixed columns, one card = one project,
 * a carrier per card, and a centered peek for the project's todos, notes and
 * files. Two people; the board stays in sync by refetching on focus and
 * after every mutation.
 */

/** Innermost hit wins: a card beat a column, so inserting after a card
 * (visible order) beats appending to the column it sits in. */
const collisionDetection: CollisionDetection = (args) => {
  const byPointer = pointerWithin(args);
  if (byPointer.length > 0) {
    const typeOf = (collision: (typeof byPointer)[number]) => {
      const data = collision.data?.droppableContainer?.data?.current as
        | { type?: string }
        | undefined;
      return data?.type;
    };
    const cardHit = byPointer.find((c) => typeOf(c) === "card");
    if (cardHit) return [cardHit];
    const columnHit = byPointer.find((c) => typeOf(c) === "column");
    if (columnHit) return [columnHit];
  }
  const byCenter = closestCenter(args);
  return byCenter.length > 0 ? [byCenter[0]] : [];
};

export function ProjectsClient() {
  const store = useBoard();
  const detailStore = useCardDetail(() => {
    void store.reload();
  });

  const [openCardId, setOpenCardId] = React.useState<string | null>(null);
  const [activeId, setActiveId] = React.useState<UniqueIdentifier | null>(null);
  const [composerDraft, setComposerDraft] = React.useState("");
  const [lastRender, setLastRender] = React.useState(() => Date.now());

  // Re-render the relative timestamps once a minute while open.
  React.useEffect(() => {
    const interval = window.setInterval(() => setLastRender(Date.now()), 60_000);
    return () => window.clearInterval(interval);
  }, []);

  const columns = React.useMemo(() => columnCards(store.cards), [store.cards]);
  const activeCard = activeId
    ? store.cards.find((c) => c.id === activeId) ?? null
    : null;
  const meId = store.me?.id ?? null;

  const openPeek = React.useCallback(
    (card: ProjectCardModel) => {
      setOpenCardId(card.id);
      void detailStore.open(card.id);
    },
    [detailStore],
  );

  const closePeek = React.useCallback(() => {
    setOpenCardId(null);
    detailStore.close();
  }, [detailStore]);

  const reportResult = (res: { ok: boolean; stale?: boolean; error?: string }, fallback: string) => {
    if (res.stale) toast.error("Quelqu'un a modifié ce projet — l'état actuel s'affiche.");
    else if (!res.ok) toast.error(res.error ?? fallback);
  };

  const takeCard = React.useCallback(
    (card: ProjectCardModel) => {
      if (!store.me) return;
      void store.updateCard(card, { carrierId: store.me.id }).then((res) => {
        if (res.ok) toast.success(`« ${card.title} » est sur ton bureau.`);
        else reportResult(res, "Impossible de prendre ce projet.");
      });
    },
    [store],
  );

  const releaseCard = React.useCallback(
    (card: ProjectCardModel) => {
      void store.updateCard(card, { carrierId: null }).then((res) => {
        if (res.ok) toast.success(`« ${card.title} » est de nouveau libre.`);
        else reportResult(res, "Impossible de lâcher ce projet.");
      });
    },
    [store],
  );

  const moveCardTo = React.useCallback(
    (card: ProjectCardModel, status: ProjectStatus) => {
      void store.moveCard(card, { status, afterId: null }).then((res) => {
        reportResult(res, "Déplacement annulé.");
      });
    },
    [store],
  );

  const createCard = React.useCallback(
    (title: string) => {
      void store.createCard(title).then((res) => {
        if (!res.ok) toast.error(res.error ?? "Création impossible.");
      });
    },
    [store],
  );

  const submitComposer = (event: React.FormEvent) => {
    event.preventDefault();
    const title = composerDraft.trim();
    if (!title) return;
    setComposerDraft("");
    createCard(title);
  };

  /* ── Drag & drop ────────────────────────────────────────────────────────── */

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const onDragStart = (event: DragStartEvent) => setActiveId(event.active.id);

  const onDragEnd = (event: DragEndEvent) => {
    setActiveId(null);
    const { active, over } = event;
    if (!over) return;
    const card = store.cards.find((c) => c.id === active.id);
    if (!card) return;
    const overData = over.data.current as { type?: string; status?: ProjectStatus } | undefined;

    let status: ProjectStatus;
    let afterId: string | null;
    if (overData?.type === "card") {
      status = overData.status as ProjectStatus;
      afterId = String(over.id);
    } else {
      status = String(over.id) as ProjectStatus;
      afterId = null;
    }
    if (status === card.status && afterId === card.id) return;
    void store.moveCard(card, { status, afterId }).then((res) => {
      reportResult(res, "Déplacement annulé.");
    });
  };

  /* ── Peek deletion ──────────────────────────────────────────────────────── */

  const deleteFromPeek = React.useCallback(() => {
    if (!openCardId) return;
    void store.deleteCard(openCardId).then((res) => {
      if (!res.ok) toast.error(res.error ?? "Suppression impossible.");
    });
    closePeek();
    toast.success("Projet supprimé.");
  }, [openCardId, store, closePeek]);

  /* ── Render ─────────────────────────────────────────────────────────────── */

  return (
    <div style={{ display: "flex", flexDirection: "column", minHeight: "100%" }}>
      {/* Header */}
      <header className={styles.projHead}>
        <div style={{ minWidth: 0 }}>
          <h1 className={styles.projTitle}>Projects</h1>
          <p className={styles.projSubtitle}>
            Le tableau partagé — un projet par carte, porté par quelqu&apos;un.
          </p>
        </div>
        <div className={styles.projHeadSide}>
          <div className={styles.projPeople} aria-label="Participants du board">
            {store.participants.map((p) => (
              <span key={p.id} className={styles.projPerson}>
                <span className={styles.projPersonInitial}>
                  {(p.name ?? p.email).slice(0, 1).toUpperCase()}
                </span>
                {p.id === meId ? "Toi" : (p.name ?? p.email)}
              </span>
            ))}
          </div>
          <span className={styles.projSync} key={lastRender}>
            <RefreshCwIcon
              size={12}
              aria-hidden
              style={{
                opacity: store.pending ? 1 : 0.5,
                animation: store.pending ? "proj-rot 900ms linear infinite" : undefined,
              }}
            />
            {store.lastSyncedAt ? `À jour ${formatRelative(store.lastSyncedAt)}` : ""}
          </span>
        </div>
      </header>

      {/* Composer */}
      <form className={styles.composer} onSubmit={submitComposer}>
        <input
          className={styles.composerInput}
          placeholder="Ajouter un projet… (Entrée pour créer)"
          value={composerDraft}
          maxLength={200}
          onChange={(event) => setComposerDraft(event.target.value)}
          disabled={store.status !== "ready"}
          aria-label="Titre du nouveau projet"
        />
        <Button type="submit" size="md" disabled={!composerDraft.trim() || store.status !== "ready"}>
          <PlusIcon size={14} /> Projet
        </Button>
      </form>

      {/* Initial load failure */}
      {store.status === "error" && (
        <div className={styles.projError} role="alert">
          <WifiOffIcon size={15} />
          <div style={{ display: "flex", flexDirection: "column", gap: 2, flex: 1, minWidth: 200 }}>
            <span style={{ fontWeight: 550 }}>
              {store.boardError ?? "Impossible de charger le board."}
            </span>
            <span style={{ fontSize: 12.5 }}>Vérifie ta connexion, puis réessaie.</span>
          </div>
          <Button variant="secondary" size="sm" onClick={() => store.reload()}>
            Réessayer
          </Button>
        </div>
      )}

      {/* Silent refresh failure — the board keeps showing the last known state */}
      {store.status === "ready" && store.refreshError && (
        <div className={styles.projError} role="alert">
          <TriangleAlertIcon size={15} />
          <span>{store.refreshError}</span>
          <Button variant="secondary" size="sm" onClick={() => store.reload()}>
            Réessayer maintenant
          </Button>
          <span className={styles.projErrorSide}>
            Le board ci-dessous affiche le dernier état connu.
          </span>
        </div>
      )}

      {/* Board */}
      {store.status === "loading" ? (
        <BoardSkeleton />
      ) : store.status === "ready" ? (
        store.cards.length === 0 ? (
          <div className={styles.projEmpty}>
            <span className={styles.projEmptyTitle}>Aucun projet pour l&apos;instant</span>
            <span className={styles.projEmptyBody}>
              Note le premier projet en haut — une idée, un chantier, un truc à ne pas
              oublier. Prends-le en charge ou laisse-le à l&apos;autre.
            </span>
          </div>
        ) : (
          <DndContext
            sensors={sensors}
            collisionDetection={collisionDetection}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
            onDragCancel={() => setActiveId(null)}
          >
            <div className={styles.boardScroller}>
              <div className={styles.board}>
                {PROJECT_STATUSES.map((status) => (
                  <BoardColumn
                    key={status}
                    status={status}
                    cards={columns[status]}
                    meId={meId}
                    onOpen={openPeek}
                    onTake={takeCard}
                    onRelease={releaseCard}
                    onMove={moveCardTo}
                    onCreateInColumn={createCard}
                  />
                ))}
              </div>
            </div>
            <DragOverlay dropAnimation={{ duration: 180, easing: "cubic-bezier(0.16, 1, 0.3, 1)" }}>
              {activeCard ? <CardGhost card={activeCard} meId={meId} /> : null}
            </DragOverlay>
          </DndContext>
        )
      ) : null}

      {/* Peek */}
      <ProjectPeek
        store={detailStore}
        meId={meId}
        participants={store.participants}
        onClose={closePeek}
        onDeleted={deleteFromPeek}
      />
    </div>
  );
}

/* ── Column ──────────────────────────────────────────────────────────────── */

interface BoardColumnProps {
  status: ProjectStatus;
  cards: ProjectCardModel[];
  meId: string | null;
  onOpen: (card: ProjectCardModel) => void;
  onTake: (card: ProjectCardModel) => void;
  onRelease: (card: ProjectCardModel) => void;
  onMove: (card: ProjectCardModel, status: ProjectStatus) => void;
  onCreateInColumn: (title: string) => void;
}

function BoardColumn({
  status,
  cards,
  meId,
  onOpen,
  onTake,
  onRelease,
  onMove,
  onCreateInColumn,
}: BoardColumnProps) {
  const drop = useDroppable({ id: status, data: { type: "column", status } });
  const [adding, setAdding] = React.useState(false);
  const [draft, setDraft] = React.useState("");

  return (
    <section
      className={styles.col}
      ref={drop.setNodeRef}
      data-dragover={drop.isOver || undefined}
      aria-label={`${STATUS_LABELS[status]} — ${cards.length} projet${cards.length > 1 ? "s" : ""}`}
    >
      <div className={styles.colHead}>
        <span className={styles.colLabel}>{STATUS_LABELS[status]}</span>
        <span className={styles.colCount}>{cards.length}</span>
        <button
          type="button"
          className={styles.colAdd}
          aria-label={`Ajouter un projet dans « ${STATUS_LABELS[status]} »`}
          onClick={() => setAdding(true)}
        >
          <PlusIcon size={14} />
        </button>
      </div>
      <div className={styles.colBody}>
        {cards.length === 0 && !adding && <p className={styles.colEmpty}>Vide</p>}
        {cards.map((card) => (
          <ProjectCard
            key={card.id}
            card={card}
            meId={meId}
            onOpen={onOpen}
            onTake={onTake}
            onRelease={onRelease}
            onMove={onMove}
          />
        ))}
        {adding && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const title = draft.trim();
              if (!title) return;
              setDraft("");
              setAdding(false);
              onCreateInColumn(title);
            }}
            style={{ display: "flex", flexDirection: "column", gap: 6 }}
          >
            <input
              className={styles.todoAddInput}
              autoFocus
              placeholder="Titre du projet…"
              value={draft}
              maxLength={200}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") setAdding(false);
              }}
              aria-label={`Nouveau projet dans « ${STATUS_LABELS[status]} »`}
            />
            <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
              <Button type="button" variant="ghost" size="sm" onClick={() => setAdding(false)}>
                Annuler
              </Button>
              <Button type="submit" size="sm" disabled={!draft.trim()}>
                Créer
              </Button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}

/* ── Skeleton ────────────────────────────────────────────────────────────── */

function BoardSkeleton() {
  return (
    <div className={styles.boardScroller} aria-hidden>
      <div className={styles.board}>
        {PROJECT_STATUSES.map((status, index) => (
          <div key={status} className={styles.col}>
            <div className={styles.colHead}>
              <span className={styles.colLabel}>{STATUS_LABELS[status]}</span>
              <span className={styles.colCount}>·</span>
            </div>
            <div className={styles.colBody}>
              <div
                style={{
                  height: 72,
                  borderRadius: 8,
                  background: "var(--ui-skeleton)",
                  animation: `proj-appear 190ms ${index * 60}ms cubic-bezier(0.16,1,0.3,1) both`,
                }}
              />
              <div
                style={{
                  height: 52,
                  borderRadius: 8,
                  background: "var(--ui-skeleton)",
                  opacity: 0.7,
                  animation: `proj-appear 190ms ${index * 60 + 60}ms cubic-bezier(0.16,1,0.3,1) both`,
                }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
