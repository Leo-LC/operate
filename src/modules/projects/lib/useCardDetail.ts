"use client";

import * as React from "react";
import type { CardDetailPayload, ProjectCard, ProjectStatus } from "../types";

/**
 * Detail store behind the project peek. Loads the card + its canvas document,
 * patches board fields (title/status/carrier), saves the canvas with a
 * debounce handled by the editor component, and uploads media for the canvas
 * through the shared direct-upload flow. Content saves are last-write-wins:
 * they skip the version guard so two people can paint on the same page.
 */

export type DetailStatus = "idle" | "loading" | "ready" | "error";

export function useCardDetail(onCardChanged: (cardId: string) => void) {
  const [status, setStatus] = React.useState<DetailStatus>("idle");
  const [error, setError] = React.useState<string | null>(null);
  /** Id of the card whose detail failed to load (drives the retry button). */
  const [errorId, setErrorId] = React.useState<string | null>(null);
  const [detail, setDetail] = React.useState<CardDetailPayload | null>(null);
  const [busy, setBusy] = React.useState(false);
  const loadedId = React.useRef<string | null>(null);

  const open = React.useCallback(async (cardId: string) => {
    loadedId.current = cardId;
    setStatus("loading");
    setError(null);
    setErrorId(null);
    setDetail(null);
    try {
      const res = await fetch(`/api/projects/cards/${cardId}/detail`, { cache: "no-store" });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(body?.error ?? "Impossible d'ouvrir ce projet.");
        setErrorId(cardId);
        setStatus("error");
        return;
      }
      const payload = (await res.json()) as CardDetailPayload;
      if (loadedId.current !== cardId) return;
      setDetail(payload);
      setStatus("ready");
    } catch {
      if (loadedId.current !== cardId) return;
      setError("Connexion impossible — réessaie.");
      setErrorId(cardId);
      setStatus("error");
    }
  }, []);

  const close = React.useCallback(() => {
    loadedId.current = null;
    setStatus("idle");
    setDetail(null);
    setError(null);
    setErrorId(null);
  }, []);

  /** Apply a board-level patch (title/status/carrier) to the open card. */
  const patchCard = React.useCallback(
    async (card: ProjectCard, patch: { title?: string; status?: ProjectStatus; carrierId?: string | null }) => {
      if (!detail) return { ok: false, error: "Projet non chargé." };
      setBusy(true);
      try {
        const res = await fetch(`/api/projects/cards/${card.id}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ ...patch, version: detail.card.version }),
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as { error?: string; stale?: boolean } | null;
          await open(card.id);
          onCardChanged(card.id);
          return { ok: false, stale: body?.stale ?? false, error: body?.error };
        }
        setDetail((d) =>
          d ? { ...d, card: { ...d.card, version: d.card.version + 1 } } : d,
        );
        onCardChanged(card.id);
        return { ok: true };
      } catch {
        return { ok: false, error: "Connexion impossible — réessaie." };
      } finally {
        setBusy(false);
      }
    },
    [detail, open, onCardChanged],
  );

  /**
   * Persist the canvas document. No version guard, no refetch — the editor
   * keeps its own state, the board just learns the card changed.
   */
  const saveContent = React.useCallback(
    async (cardId: string, content: unknown[]) => {
      try {
        const res = await fetch(`/api/projects/cards/${cardId}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ content }),
        });
        if (res.ok) onCardChanged(cardId);
        else {
          const body = (await res.json().catch(() => null)) as { error?: string } | null;
          return { ok: false, error: body?.error ?? "Sauvegarde impossible." };
        }
        return { ok: true };
      } catch {
        return { ok: false, error: "Connexion impossible — réessaie." };
      }
    },
    [onCardChanged],
  );

  /**
   * Three-step direct upload (mirrors the employee-docs pattern): signed
   * upload URL → browser PUT → server-side confirm. The returned value is
   * the stable `sb://` reference the canvas block keeps; reads re-sign it.
   */
  const uploadMedia = React.useCallback(
    async (cardId: string, file: File): Promise<{ ok: true; url: string } | { ok: false; error: string }> => {
      setBusy(true);
      try {
        const initRes = await fetch(`/api/projects/cards/${cardId}/files`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            op: "request-upload",
            file_name: file.name,
            mime_type: file.type,
            size_bytes: file.size,
          }),
        });
        if (!initRes.ok) {
          const body = (await initRes.json().catch(() => null)) as { error?: string } | null;
          return { ok: false, error: body?.error ?? "Upload impossible." };
        }
        const init = (await initRes.json()) as { storage_path: string; signed_url: string };

        const putRes = await fetch(init.signed_url, {
          method: "PUT",
          headers: { "content-type": file.type },
          body: file,
        });
        if (!putRes.ok) {
          return { ok: false, error: "L'upload a échoué — réessaie." };
        }

        const confirmRes = await fetch(`/api/projects/cards/${cardId}/files`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            op: "confirm",
            storage_path: init.storage_path,
            file_name: file.name,
          }),
        });
        if (!confirmRes.ok) {
          const body = (await confirmRes.json().catch(() => null)) as { error?: string } | null;
          return { ok: false, error: body?.error ?? "L'upload n'a pas été validé." };
        }
        return { ok: true, url: `sb://project-files/${init.storage_path}` };
      } catch {
        return { ok: false, error: "Connexion impossible — réessaie." };
      } finally {
        setBusy(false);
      }
    },
    [],
  );

  return {
    status,
    error,
    errorId,
    detail,
    busy,
    open,
    close,
    patchCard,
    saveContent,
    uploadMedia,
  };
}

export type CardDetailStore = ReturnType<typeof useCardDetail>;
