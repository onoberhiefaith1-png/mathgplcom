/**
 * NB-9: an MCQ question's linked activity opens the REAL Academia pages
 * (the question card with Practice / Play, the Practice Smartboard, the Game)
 * inside the region the Smartboard covers, in a same-site frame. The frame is
 * named so every page inside it knows to drop the app chrome; the name stays
 * with the frame across its own navigations.
 */
import { useEffect, useState, useSyncExternalStore } from "react";

export const MCQ_EMBED_FRAME = "mcq-activity-embed";

export function isMcqEmbedWindow(w: { name?: string; self?: unknown; top?: unknown } | undefined = typeof window !== "undefined" ? window : undefined): boolean {
  if (!w) return false;
  let framed = true;
  try { framed = w.self !== w.top; } catch { framed = true; }
  return framed && w.name === MCQ_EMBED_FRAME;
}

/** False on the server and the first client render, so hydration matches. */
export function useMcqEmbed(): boolean {
  const [embed, setEmbed] = useState(false);
  useEffect(() => { setEmbed(isMcqEmbedWindow()); }, []);
  return embed;
}

/** The Academia page a linked activity opens on (the card with Practice / Play). */
export function embeddedActivityHref(activity: { id: string; kind: string }): string {
  return activity.kind === "mcq" ? `/academia/mcq/${activity.id}` : `/academia/activity/${activity.id}`;
}

// ── Half screen vs full screen ─────────────────────────────────────────────
// In the half-screen region there is no video and no split: only the board.
// The MCQ page (the frame's parent, same site) owns the full-screen state;
// pages inside the frame read it from there, so it survives their navigation.
const FULL_EVENT = "mcq-embed-full";
type FullHost = Window & { __mcqEmbedFull?: boolean };

/** Called by the region on the MCQ page whenever full screen changes. */
export function setMcqEmbedFull(full: boolean, host: Window | undefined = typeof window !== "undefined" ? window : undefined): void {
  if (!host) return;
  (host as FullHost).__mcqEmbedFull = full;
  host.dispatchEvent(new Event(FULL_EVENT));
}

const embedHost = (): FullHost | null => {
  if (typeof window === "undefined" || !isMcqEmbedWindow()) return null;
  try { return window.parent as FullHost; } catch { return null; }
};

/** Inside the region: true only while it is full screen. Everywhere else: true. */
export function mcqEmbedVideoAllowed(): boolean {
  const host = embedHost();
  if (!host) return true;
  try { return !!host.__mcqEmbedFull; } catch { return false; }
}

export function useMcqEmbedVideoAllowed(): boolean {
  return useSyncExternalStore(
    (notify) => {
      const host = embedHost();
      if (!host) return () => undefined;
      try { host.addEventListener(FULL_EVENT, notify); } catch { return () => undefined; }
      return () => { try { host.removeEventListener(FULL_EVENT, notify); } catch { /* gone */ } };
    },
    mcqEmbedVideoAllowed,
    () => true,
  );
}
