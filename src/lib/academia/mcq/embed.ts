/**
 * NB-9: an MCQ question's linked activity opens the REAL Academia pages
 * (the question card with Practice / Play, the Practice Smartboard, the Game)
 * inside the region the Smartboard covers, in a same-site frame. The frame is
 * named so every page inside it knows to drop the app chrome; the name stays
 * with the frame across its own navigations.
 */
import { useEffect, useState } from "react";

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
