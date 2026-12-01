/**
 * Remembers where a teacher was in a long page (e.g. the 50th question of a
 * lesson note) so coming back lands on the same spot and the same question.
 *
 * The position is kept per key in sessionStorage (this tab only) as:
 * - `top`: the raw scroll offset, and
 * - an anchor: the index of the top-level content block at the top of the
 *   view plus how far it was scrolled past, so a page whose content arrives
 *   late or lays out slightly differently still lands on the same block.
 */
export const SCROLL_MEMORY_PREFIX = "mathemagine.scroll:";

export type ScrollMemory = {
  top: number;
  /** Index of the top-level block at the top of the view. */
  anchorIndex: number | null;
  /** Pixels of that block already scrolled past (>= 0). */
  anchorOffset: number;
  /** Total blocks when saved; restore waits until at least this many exist. */
  blockCount: number;
  savedAt: number;
};

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

export function scrollMemoryKey(
  ...parts: (string | null | undefined)[]
): string {
  return SCROLL_MEMORY_PREFIX + parts.map((p) => p ?? "-").join(":");
}

export function saveScrollMemory(
  key: string,
  memory: ScrollMemory,
  store: Storage | null = storage(),
) {
  if (!store) return;
  try {
    store.setItem(key, JSON.stringify(memory));
  } catch {
    /* storage full or private mode: nothing to remember */
  }
}

export function readScrollMemory(
  key: string,
  store: Storage | null = storage(),
): ScrollMemory | null {
  if (!store) return null;
  try {
    const raw = store.getItem(key);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<ScrollMemory>;
    if (typeof v.top !== "number" || !Number.isFinite(v.top) || v.top < 0)
      return null;
    return {
      top: v.top,
      anchorIndex:
        typeof v.anchorIndex === "number" && v.anchorIndex >= 0
          ? v.anchorIndex
          : null,
      anchorOffset:
        typeof v.anchorOffset === "number" && Number.isFinite(v.anchorOffset)
          ? Math.max(0, v.anchorOffset)
          : 0,
      blockCount: typeof v.blockCount === "number" ? v.blockCount : 0,
      savedAt: typeof v.savedAt === "number" ? v.savedAt : 0,
    };
  } catch {
    return null;
  }
}

/** Geometry of one block relative to the scroller's content (not the viewport). */
export type BlockBox = { top: number; height: number };

/**
 * Which block sits at the top of the view, and how far into it the view is.
 * `blocks` are content-relative boxes in document order.
 */
export function captureAnchor(
  scrollTop: number,
  blocks: BlockBox[],
): { anchorIndex: number | null; anchorOffset: number } {
  for (let i = 0; i < blocks.length; i += 1) {
    const b = blocks[i];
    if (b.top + b.height > scrollTop)
      return { anchorIndex: i, anchorOffset: Math.max(0, scrollTop - b.top) };
  }
  return { anchorIndex: null, anchorOffset: 0 };
}

/**
 * Where to scroll to bring the remembered spot back, or null while the
 * content is not there yet (fewer blocks than saved, or too short to reach).
 */
export function restoreTarget(
  memory: ScrollMemory,
  blocks: BlockBox[],
  scrollHeight: number,
  clientHeight: number,
): number | null {
  if (
    blocks.length < Math.min(memory.blockCount, (memory.anchorIndex ?? -1) + 1)
  )
    return null;
  const maxTop = Math.max(0, scrollHeight - clientHeight);
  let target = memory.top;
  if (memory.anchorIndex != null && blocks[memory.anchorIndex]) {
    const b = blocks[memory.anchorIndex];
    target = b.top + Math.min(memory.anchorOffset, Math.max(0, b.height - 1));
  }
  if (target > maxTop + 1) return null;
  return Math.max(0, Math.min(target, maxTop));
}
