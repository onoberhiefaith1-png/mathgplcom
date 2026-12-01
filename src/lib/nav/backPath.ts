/**
 * THE BACK PATH — one rule for every Back in the app.
 *
 * Back retraces the exact path the user walked, one step per press, and
 * repeated presses always end at the front door (the building, "/"):
 *  - an entry the user never touched (a gate or redirect that pushed straight
 *    through) is not a step;
 *  - going round in a circle (a quick toggle between two views, or a page
 *    that links back to where you came from) is erased, so Back never
 *    bounces between two pages and never "goes forward";
 *  - when there is no earlier step (a page opened directly), Back climbs to
 *    the parent page and on up to the building, replacing as it goes.
 *
 * Pure: everything here is a function of the recorded entries, so it is
 * tested without a browser. `navEngine.ts` wires it to the router.
 */

export type NavAction = "PUSH" | "REPLACE" | "BACK" | "FORWARD" | "GO";

export interface NavEntry {
  /** pathname + search (hash ignored). */
  key: string;
  /** When the entry was last arrived at. */
  arrivedAt: number;
  /** How it was last arrived at. */
  arrivedBy: NavAction;
  /** Left by an automatic push before the user touched it (gate/redirect). */
  transient?: boolean;
}

export interface NavState {
  /** Indexed by the browser history index of the entry. */
  entries: (NavEntry | null)[];
  index: number;
}

export const EMPTY_NAV: NavState = { entries: [], index: -1 };

/** One spelling per query: sorted keys, and the router's JSON-quoted strings unquoted. */
const normalSearch = (search: string): string => {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const pairs: [string, string][] = [];
  params.forEach((value, key) => {
    let v = value;
    if (/^".*"$/.test(v)) { try { v = String(JSON.parse(v)); } catch { /* keep */ } }
    pairs.push([key, v]);
  });
  pairs.sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));
  const out = new URLSearchParams(pairs).toString();
  return out ? `?${out}` : "";
};

export const navKey = (pathname: string, search = ""): string => {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname || "/";
  return `${path}${search && search !== "?" ? normalSearch(search) : ""}`;
};

export const pathOf = (key: string): string => key.split("?")[0] || "/";

/** Record one history change. `lastInputAt` = time of the user's last pointer/key input. */
export function recordNav(
  state: NavState,
  change: { index: number; key: string; action: NavAction; now: number; lastInputAt: number },
): NavState {
  const entries = state.entries.slice();
  const index = Number.isFinite(change.index) && change.index >= 0 ? Math.floor(change.index) : Math.max(0, state.index + (change.action === "PUSH" ? 1 : 0));
  if (change.action === "PUSH") {
    const prev = entries[state.index];
    // Left by a push before the user ever interacted with it: a pass-through.
    if (prev && state.index === index - 1 && change.lastInputAt < prev.arrivedAt) {
      entries[state.index] = { ...prev, transient: true };
    }
    entries.length = index; // a push discards everything forward of it
  }
  const existing = entries[index];
  if (change.action === "PUSH" || change.action === "REPLACE" || !existing || existing.key !== change.key) {
    entries[index] = { key: change.key, arrivedAt: change.now, arrivedBy: change.action };
  } else {
    entries[index] = { ...existing, arrivedAt: change.now, arrivedBy: change.action };
  }
  return { entries, index };
}

/**
 * The path that leads to the current entry, as history indices, oldest first.
 * Pass-through entries are skipped and loops are erased: revisiting a page
 * cuts the path back to that page's first visit.
 */
export function backPath(state: NavState): number[] {
  const path: number[] = [];
  const at = new Map<string, number>();
  for (let i = 0; i <= state.index; i += 1) {
    const entry = state.entries[i];
    if (!entry) continue;
    if (entry.transient && i !== state.index) continue;
    const seen = at.get(entry.key);
    if (seen !== undefined) {
      // Loop: drop everything after the first visit and move that visit here.
      for (const removed of path.splice(seen)) {
        const key = state.entries[removed]?.key;
        if (key !== undefined) at.delete(key);
      }
    }
    at.set(entry.key, path.length);
    path.push(i);
  }
  return path;
}

export type BackTarget =
  | { kind: "go"; delta: number; key: string }
  | { kind: "replace"; to: string }
  | { kind: "none" };

/**
 * Where one press of Back goes.
 * `parentOf` gives the page above a path that really exists (null at the top).
 */
export function backTarget(
  state: NavState,
  opts: { landing: string; parentOf: (path: string) => string | null; fallback?: string | null },
): BackTarget {
  const path = backPath(state);
  const current = state.entries[state.index];
  if (path.length >= 2) {
    const target = path[path.length - 2];
    return { kind: "go", delta: target - state.index, key: state.entries[target]!.key };
  }
  const here = current ? pathOf(current.key) : opts.landing;
  if (here === opts.landing) return { kind: "none" };
  const fallback = opts.fallback && pathOf(opts.fallback) !== here ? opts.fallback : null;
  const up = fallback ?? opts.parentOf(here) ?? opts.landing;
  return { kind: "replace", to: up };
}

/**
 * A push to a page that is already on the path behind the user (a Back
 * button wired to a fixed page, a breadcrumb, a quick toggle) is the same as
 * going back to it: return the history delta, or null for a real new step.
 */
export function stepBackTo(state: NavState, key: string): number | null {
  const path = backPath(state);
  for (let i = path.length - 2; i >= 0; i -= 1) {
    const entry = state.entries[path[i]];
    if (entry && entry.key === key) return path[i] - state.index;
  }
  return null;
}

/** True when `target` is a page above `current` in the address (an "up" link). */
export function isAncestorPath(target: string, current: string): boolean {
  const t = target.length > 1 ? target.replace(/\/+$/, "") : target;
  const c = current.length > 1 ? current.replace(/\/+$/, "") : current;
  if (t === c) return false;
  if (t === "/") return false; // the building is a real step, not an "up" link
  return c.startsWith(`${t}/`);
}

/**
 * The user came back here and, before touching anything, the page pushed
 * them forward again (a gate or an on-mount redirect). Back must keep going
 * back instead of bouncing.
 */
export function isBounce(state: NavState, now: number, lastInputAt: number, windowMs = 2500): boolean {
  const entry = state.entries[state.index];
  if (!entry) return false;
  const back = entry.arrivedBy === "BACK" || entry.arrivedBy === "GO";
  return back && lastInputAt < entry.arrivedAt && now - entry.arrivedAt < windowMs;
}

/** The nearest page above `path` that `exists`, climbing one segment at a time. */
export function parentChain(path: string, exists: (path: string) => boolean, landing = "/"): string | null {
  let p = path.length > 1 ? path.replace(/\/+$/, "") : path;
  if (p === landing || p === "/") return null;
  while (p.includes("/")) {
    p = p.slice(0, p.lastIndexOf("/"));
    if (!p) return landing;
    if (p === landing || exists(p)) return p;
  }
  return landing;
}
