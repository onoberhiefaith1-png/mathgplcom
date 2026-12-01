/**
 * Academia catalog (Class → Subject → Topic → Subtopic → Session): after the
 * teacher picks a row, the next level brings itself into view.
 */
/** When the teacher last picked a row in a catalog column (ms since epoch). */
let lastPickAt = 0;
/** How long after a pick the next column may still bring itself into view. */
const REVEAL_WINDOW_MS = 4000;

/**
 * Bring the next level into view after a pick, without manual scrolling.
 * Columns stack on phones and tablets, so a picked Class's Subjects (and so
 * on) sit below the fold; side by side on wide screens nothing moves. Only a
 * pick made in the last few seconds reveals, never a trail restored on load.
 */
export function revealColumn(el: HTMLElement | null, now = Date.now()) {
  if (!el || typeof window === "undefined") return false;
  if (now - lastPickAt > REVEAL_WINDOW_MS) return false;
  const first = el.querySelector<HTMLElement>("[data-column-row]");
  const target = (first ?? el).getBoundingClientRect();
  const viewH = window.innerHeight || document.documentElement.clientHeight;
  const sticky = 96; // the workspace header stays on top of the page
  // Already readable (its first row is on screen below the header): stay put.
  if (target.top >= sticky && target.bottom <= viewH - 8) return false;
  const reduce = window.matchMedia?.(
    "(prefers-reduced-motion: reduce)",
  )?.matches;
  el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  return true;
}

export function markColumnPick(now = Date.now()) {
  lastPickAt = now;
}
