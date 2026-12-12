"use client";

import * as React from "react";
import { BlockNoteView } from "@blocknote/ariakit";
import { useCreateBlockNote } from "@blocknote/react";
import type { PartialBlock } from "@blocknote/core";
import "@blocknote/core/fonts/inter.css";
import "@blocknote/ariakit/style.css";
import { toast } from "sonner";
import type { CardDetailStore } from "../lib/useCardDetail";
import styles from "../projects.module.css";

/**
 * The free-form page behind a project card: one BlockNote document. The "/"
 * menu inserts headings, lists, checklists, tables, images (uploads go to the
 * project bucket) and links out of the box. Saves are debounced and
 * last-write-wins; signed image URLs are folded back server-side.
 */

const SAVE_DEBOUNCE_MS = 800;

export interface ProjectCanvasProps {
  store: CardDetailStore;
  cardId: string;
  initialContent: unknown;
}

export function ProjectCanvas({ store, cardId, initialContent }: ProjectCanvasProps) {
  // BlockNote rejects an empty array as initialContent — undefined renders
  // an empty page instead.
  const initial = React.useMemo(
    () =>
      Array.isArray(initialContent) && initialContent.length > 0
        ? (initialContent as PartialBlock[])
        : undefined,
    [initialContent],
  );

  // The store's upload flow returns a display URL (freshly signed); the
  // server folds signed URLs back to the stable reference on save.
  const uploadFile = React.useCallback(
    async (file: File): Promise<string> => {
      const res = await store.uploadMedia(cardId, file);
      if (!res.ok) {
        toast.error(res.error);
        throw new Error(res.error);
      }
      return res.url;
    },
    [store, cardId],
  );

  const editor = useCreateBlockNote({ initialContent: initial, uploadFile });

  const latestDoc = React.useRef<PartialBlock[] | null>(null);
  const savedDoc = React.useRef<string>(JSON.stringify(initial));
  const timer = React.useRef<number | null>(null);

  const flush = React.useCallback(async () => {
    const doc = latestDoc.current;
    if (doc === null) return;
    latestDoc.current = null;
    const payload = JSON.stringify(doc);
    if (payload === savedDoc.current) return;
    const res = await store.saveContent(cardId, doc);
    if (res.ok) savedDoc.current = payload;
    else toast.error(res.error ?? "Sauvegarde impossible.");
  }, [store, cardId]);

  React.useEffect(
    () => () => {
      // Closing the peek mid-edit: flush what the debounce hasn't sent yet.
      if (timer.current !== null) window.clearTimeout(timer.current);
      void flush();
    },
    [flush],
  );

  return (
    <div className={styles.canvas} data-busy={store.busy || undefined}>
      <BlockNoteView
        editor={editor}
        theme={document.documentElement.classList.contains("dark") ? "dark" : "light"}
        editable
        onChange={() => {
          latestDoc.current = editor.document;
          if (timer.current !== null) window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => void flush(), SAVE_DEBOUNCE_MS);
        }}
      />
    </div>
  );
}

export default ProjectCanvas;
