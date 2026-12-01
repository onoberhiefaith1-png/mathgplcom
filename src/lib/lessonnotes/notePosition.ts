/**
 * "Put me back where I was" for a lesson note.
 *
 * Leaving a note (Floating on question 37 of 50, or anywhere else) remembers
 * which heading was at the top of the screen and how far below the top it
 * sat. Coming back, the note scrolls to that same heading as soon as it has
 * rendered — and keeps it there while the rest of the note is still loading
 * (images, diagrams, math), until the teacher scrolls herself.
 */

const KEY = (notebookId: string) => `mathgpl:note-position:${notebookId}`;
export const HEADING_SELECTOR = ".section-heading-wrapper";

export interface NotePosition {
  scrollTop: number;
  /** The heading the teacher was on: its order in the note and its text. */
  anchor: { index: number; text: string; offset: number } | null;
  savedAt: number;
  /** Saved for a question the teacher acted on (Floating): not overwritten on leave. */
  pinned?: boolean;
}

const headingText = (el: Element) => (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
const topWithin = (el: Element, container: HTMLElement) =>
  el.getBoundingClientRect().top - container.getBoundingClientRect().top;

/**
 * Where the teacher is now. `heading` = the question she acted on (Floating);
 * without it, the heading nearest the top of the screen.
 */
export function captureNotePosition(container: HTMLElement, heading?: Element | null, now = Date.now()): NotePosition {
  const headings = Array.from(container.querySelectorAll(HEADING_SELECTOR));
  let el: Element | null = heading ? (heading.closest(HEADING_SELECTOR) ?? heading) : null;
  if (!el) {
    // The last heading at or above the top third of the view.
    const limit = container.clientHeight / 3;
    for (const h of headings) {
      if (topWithin(h, container) <= limit) el = h;
      else break;
    }
  }
  const index = el ? headings.indexOf(el) : -1;
  return {
    scrollTop: container.scrollTop,
    anchor: el && index >= 0 ? { index, text: headingText(el), offset: topWithin(el, container) } : null,
    savedAt: now,
    ...(heading ? { pinned: true } : {}),
  };
}

/** The note a scroll container belongs to (its `data-note-scroll` value). */
export const noteStorageKey = (container: Element): string | null => container.getAttribute("data-note-scroll") || null;

export function saveNotePosition(notebookId: string, position: NotePosition): void {
  try { sessionStorage.setItem(KEY(notebookId), JSON.stringify(position)); } catch { /* private mode */ }
}

export function readNotePosition(notebookId: string): NotePosition | null {
  try {
    const raw = sessionStorage.getItem(KEY(notebookId));
    const p = raw ? (JSON.parse(raw) as NotePosition) : null;
    return p && typeof p.scrollTop === "number" ? p : null;
  } catch {
    return null;
  }
}

/** The heading to return to: same order and text, else the same text, else the same order. */
export function findAnchor(container: HTMLElement, anchor: NonNullable<NotePosition["anchor"]>): Element | null {
  const headings = Array.from(container.querySelectorAll(HEADING_SELECTOR));
  const at = headings[anchor.index];
  if (at && headingText(at) === anchor.text) return at;
  const byText = anchor.text ? headings.filter((h) => headingText(h) === anchor.text) : [];
  if (byText.length) {
    return byText.reduce((best, h) => Math.abs(headings.indexOf(h) - anchor.index) < Math.abs(headings.indexOf(best) - anchor.index) ? h : best);
  }
  return at ?? null;
}

/** The scrollTop that puts the teacher back, or null while the note has not rendered that far. */
export function targetScrollTop(container: HTMLElement, position: NotePosition): number | null {
  if (position.anchor) {
    const el = findAnchor(container, position.anchor);
    if (el) return Math.max(0, container.scrollTop + topWithin(el, container) - position.anchor.offset);
  }
  const max = container.scrollHeight - container.clientHeight;
  if (position.scrollTop <= 0) return 0;
  return max >= position.scrollTop ? position.scrollTop : null;
}

/**
 * Restore and hold the position while content keeps loading. Stops after
 * `timeoutMs`, or as soon as the teacher scrolls, taps or types.
 */
export function restoreNotePosition(
  container: HTMLElement,
  position: NotePosition,
  opts: { timeoutMs?: number; onStop?: () => void; frame?: (cb: () => void) => number; cancelFrame?: (id: number) => void; now?: () => number } = {},
): () => void {
  const frame = opts.frame ?? ((cb) => window.requestAnimationFrame(cb));
  const cancelFrame = opts.cancelFrame ?? ((id) => window.cancelAnimationFrame(id));
  const now = opts.now ?? (() => Date.now());
  const until = now() + (opts.timeoutMs ?? 8000);
  let stopped = false;
  let id = 0;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    cancelFrame(id);
    opts.onStop?.();
    for (const type of ["wheel", "touchstart", "pointerdown", "keydown"]) container.removeEventListener(type, stop, true);
  };
  for (const type of ["wheel", "touchstart", "pointerdown", "keydown"]) container.addEventListener(type, stop, { capture: true, passive: true });
  const tick = () => {
    if (stopped) return;
    const top = targetScrollTop(container, position);
    if (top !== null && Math.abs(container.scrollTop - top) > 1) container.scrollTop = top;
    if (now() >= until) { stop(); return; }
    id = frame(tick);
  };
  tick();
  return stop;
}
