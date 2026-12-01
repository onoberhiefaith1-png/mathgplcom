import { useEffect, useRef, type RefObject } from "react";
import { captureNotePosition, readNotePosition, restoreNotePosition, saveNotePosition } from "@/lib/lessonnotes/notePosition";

/**
 * Keeps a lesson note's place: remembers it while the teacher scrolls and on
 * leaving, and puts her back on the same question when she returns.
 */
export function useNotePosition(container: RefObject<HTMLElement | null>, notebookId: string | null | undefined, ready: boolean) {
  const restoring = useRef(false);
  const restoredFor = useRef<string | null>(null);

  useEffect(() => {
    const el = container.current;
    if (!el || !notebookId) return;
    let timer = 0;
    const save = () => {
      if (restoring.current) return;
      saveNotePosition(notebookId, captureNotePosition(el));
    };
    const onScroll = () => { window.clearTimeout(timer); timer = window.setTimeout(save, 200); };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.clearTimeout(timer);
      el.removeEventListener("scroll", onScroll);
      // Leaving the note (Floating, Smartboard, anywhere): keep the place —
      // unless the question just acted on was already remembered exactly.
      const last = readNotePosition(notebookId);
      const pinnedJustNow = !!last?.pinned && Date.now() - last.savedAt < 5000;
      if (!restoring.current && !pinnedJustNow && el.isConnected) save();
    };
  }, [container, notebookId]);

  useEffect(() => {
    const el = container.current;
    if (!el || !notebookId || !ready || restoredFor.current === notebookId) return;
    restoredFor.current = notebookId;
    const saved = readNotePosition(notebookId);
    if (!saved || (saved.scrollTop <= 0 && !saved.anchor)) return;
    restoring.current = true;
    const stop = restoreNotePosition(el, saved, { onStop: () => { restoring.current = false; } });
    return stop;
  }, [container, notebookId, ready]);
}
