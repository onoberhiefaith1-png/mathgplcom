// When highlights are re-saved (the Highlighting page writes on load), only
// lines that still belong to a live highlight should be kept. Text lines are
// owned by the highlight's uid (`sourceUid`). Table / Math Builder workspace
// lines are owned by the highlighted object's `objId`, and often have no
// sourceUid — one table highlight expands into many generated groups.
// Filtering on sourceUid alone wiped those groups, so they vanished when the
// teacher went back through Lesson Notes / Highlighting, and Assign saw no
// playable steps.

import type { FloatingLine } from "@/lib/lessonnotes/floatingCompile";

export type HighlightRef = {
  uid?: string;
  notebookOnly?: boolean;
  object?: { objId?: string } | null;
};

export const keepPreparedFloatingLines = <L extends Pick<FloatingLine, "sourceUid" | "table">>(
  highlights: readonly HighlightRef[],
  lines: readonly L[],
): L[] => {
  const liveUids = new Set(
    highlights
      .filter((h) => !h.notebookOnly)
      .map((h) => String(h.uid ?? "").trim())
      .filter(Boolean),
  );
  const liveTableIds = new Set(
    highlights
      .filter((h) => !h.notebookOnly && h.object?.objId)
      .map((h) => String(h.object!.objId)),
  );
  return lines.filter((line) => {
    const uid = String((line as { sourceUid?: string }).sourceUid ?? "").trim();
    if (uid && liveUids.has(uid)) return true;
    const tableId = line.table?.objId;
    return !!tableId && liveTableIds.has(tableId);
  });
};

export const hasPlayableFloatingSteps = (
  lines: readonly { fillers?: string[]; notebookOnly?: boolean; noteOnly?: boolean }[],
): boolean =>
  lines.some((line) => !line.notebookOnly && !line.noteOnly && (line.fillers?.length ?? 0) > 0);
