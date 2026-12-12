"use client";

import * as React from "react";
import type {
  BoardPayload,
  CardMovement,
  ProjectCard,
  ProjectParticipant,
  ProjectStatus,
} from "../types";

/**
 * Client store for the shared board. Small by design: the board is a handful
 * of cards between two people, so every mutation refetches the full board
 * after an optimistic local update — correctness comes from reconciliation,
 * not from delta bookkeeping.
 */

export type BoardStatus = "loading" | "ready" | "error";

export interface CardPatch {
  title?: string;
  status?: ProjectStatus;
  carrierId?: string | null;
  afterId?: string | null;
}

export function useBoard() {
  const [status, setStatus] = React.useState<BoardStatus>("loading");
  const [cards, setCards] = React.useState<ProjectCard[]>([]);
  const [participants, setParticipants] = React.useState<ProjectParticipant[]>([]);
  const [me, setMe] = React.useState<ProjectParticipant | null>(null);
  const [boardError, setBoardError] = React.useState<string | null>(null);
  const [refreshError, setRefreshError] = React.useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const mounted = React.useRef(true);

  const load = React.useCallback(async (mode: "initial" | "silent") => {
    if (mode === "initial") setStatus("loading");
    try {
      const res = await fetch("/api/projects/board", { cache: "no-store" });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        const message =
          res.status === 503
            ? "Le board n'est pas encore prêt dans cet environnement."
            : res.status === 403
              ? "Ton compte ne fait pas partie de ce board."
              : body?.error ?? "Impossible de charger le board.";
        if (mode === "initial") {
          setBoardError(message);
          setStatus("error");
        } else {
          setRefreshError(message);
        }
        return;
      }
      const payload = (await res.json()) as BoardPayload;
      if (!mounted.current) return;
      setCards(payload.cards);
      setParticipants(payload.participants);
      setMe(payload.me);
      setBoardError(null);
      setRefreshError(null);
      setLastSyncedAt(new Date().toISOString());
      setStatus("ready");
    } catch {
      if (!mounted.current) return;
      if (mode === "initial") {
        setBoardError("Connexion impossible. Vérifie ta connexion puis réessaie.");
        setStatus("error");
      } else {
        setRefreshError("Connexion impossible — le board affiche le dernier état connu.");
      }
    }
  }, []);

  React.useEffect(() => {
    mounted.current = true;
    void load("initial");
    return () => {
      mounted.current = false;
    };
  }, [load]);

  // Keep the two people in sync without realtime: refresh when the tab
  // regains focus and on a slow interval while open.
  React.useEffect(() => {
    if (status !== "ready") return;
    const onFocus = () => void load("silent");
    const interval = window.setInterval(() => void load("silent"), 20_000);
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
    };
  }, [status, load]);

  const createCard = React.useCallback(
    async (title: string): Promise<{ ok: boolean; error?: string }> => {
      setPending(true);
      try {
        const res = await fetch("/api/projects/board", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ title }),
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as { error?: string } | null;
          return { ok: false, error: body?.error ?? "Création impossible." };
        }
        await load("silent");
        return { ok: true };
      } catch {
        return { ok: false, error: "Connexion impossible — réessaie." };
      } finally {
        setPending(false);
      }
    },
    [load],
  );

  const updateCard = React.useCallback(
    async (card: ProjectCard, patch: CardPatch): Promise<{ ok: boolean; stale?: boolean; error?: string }> => {
      // Optimistic: the UI moves now, the refetch reconciles.
      setCards((prev) =>
        prev.map((c) =>
          c.id === card.id
            ? {
                ...c,
                title: patch.title ?? c.title,
                status: patch.status ?? c.status,
                carrierId:
                  patch.carrierId !== undefined
                    ? patch.carrierId
                    : c.carrierId,
                carrierName:
                  patch.carrierId !== undefined
                    ? patch.carrierId === null
                      ? null
                      : participants.find((p) => p.id === patch.carrierId)?.name ?? c.carrierName
                    : c.carrierName,
                doneAt:
                  patch.status !== undefined
                    ? patch.status === "done"
                      ? new Date().toISOString()
                      : null
                    : c.doneAt,
              }
            : c,
        ),
      );
      setPending(true);
      try {
        const res = await fetch(`/api/projects/cards/${card.id}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ ...patch, version: card.version }),
        });
        if (res.status === 409) {
          await load("silent");
          return { ok: false, stale: true };
        }
        if (!res.ok) {
          await load("silent");
          const body = (await res.json().catch(() => null)) as { error?: string } | null;
          return { ok: false, error: body?.error ?? "Mise à jour impossible." };
        }
        await load("silent");
        return { ok: true };
      } catch {
        await load("silent");
        return { ok: false, error: "Connexion impossible — réessaie." };
      } finally {
        setPending(false);
      }
    },
    [load, participants],
  );

  const moveCard = React.useCallback(
    async (card: ProjectCard, movement: CardMovement) => {
      return updateCard(card, { status: movement.status, afterId: movement.afterId });
    },
    [updateCard],
  );

  const deleteCard = React.useCallback(
    async (cardId: string): Promise<{ ok: boolean; error?: string }> => {
      setCards((prev) => prev.filter((c) => c.id !== cardId));
      setPending(true);
      try {
        const res = await fetch(`/api/projects/cards/${cardId}`, { method: "DELETE" });
        if (!res.ok) {
          await load("silent");
          const body = (await res.json().catch(() => null)) as { error?: string } | null;
          return { ok: false, error: body?.error ?? "Suppression impossible." };
        }
        await load("silent");
        return { ok: true };
      } catch {
        await load("silent");
        return { ok: false, error: "Connexion impossible — réessaie." };
      } finally {
        setPending(false);
      }
    },
    [load],
  );

  return {
    status,
    cards,
    participants,
    me,
    boardError,
    refreshError,
    lastSyncedAt,
    pending,
    reload: () => load("silent"),
    createCard,
    updateCard,
    moveCard,
    deleteCard,
  };
}

export type BoardStore = ReturnType<typeof useBoard>;
