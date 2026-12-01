/**
 * Wires the Back path (backPath.ts) to the router's history. One instance per
 * tab; the recorded path survives a reload (sessionStorage, keyed by the
 * history index the router stores in every entry).
 */
import {
  EMPTY_NAV,
  backTarget,
  isAncestorPath,
  isBounce,
  navKey,
  parentChain,
  pathOf,
  recordNav,
  stepBackTo,
  type NavAction,
  type NavState,
} from "./backPath";

const STORE = "mathgpl:nav-path";
/** The building. The installed Academia app's front door is its own home. */
export const LANDING = "/";

type HistoryLike = {
  location: { pathname: string; search: string; state?: Record<string, unknown> | null };
  subscribe: (cb: (event: { action?: { type?: string } }) => void) => () => void;
  go: (n: number) => void;
};
export type RouterLike = {
  history: HistoryLike;
  getMatchedRoutes?: (pathname: string) => [unknown[], Record<string, string>, { id?: string; path?: string } | undefined];
  navigate: (opts: { to: string; search?: unknown; hash?: string; replace?: boolean; resetScroll?: boolean }) => unknown;
};

let state: NavState = EMPTY_NAV;
let lastInputAt = 0;
let installed: RouterLike | null = null;
let unsubscribe: (() => void) | null = null;

const load = (): NavState => {
  try {
    const raw = typeof sessionStorage !== "undefined" ? sessionStorage.getItem(STORE) : null;
    const parsed = raw ? (JSON.parse(raw) as NavState) : null;
    if (parsed && Array.isArray(parsed.entries) && typeof parsed.index === "number") return parsed;
  } catch { /* private mode or bad JSON */ }
  return EMPTY_NAV;
};
const save = () => {
  try { sessionStorage.setItem(STORE, JSON.stringify(state)); } catch { /* full or private mode */ }
};

const indexOf = (history: HistoryLike) => Number((history.location.state as Record<string, unknown> | null | undefined)?.__TSR_index ?? NaN);
const keyOf = (history: HistoryLike) => navKey(history.location.pathname, history.location.search);
const markInput = () => { lastInputAt = Date.now(); };

export function installNavEngine(router: RouterLike): () => void {
  if (installed === router && unsubscribe) return unsubscribe;
  unsubscribe?.();
  installed = router;
  if (state === EMPTY_NAV) state = load();
  const history = router.history;
  const index = indexOf(history);
  // First sight of this tab (or a reload): resync the current entry.
  state = recordNav(state, { index: Number.isFinite(index) ? index : 0, key: keyOf(history), action: "REPLACE", now: Date.now(), lastInputAt: Date.now() });
  save();
  const stop = history.subscribe((event) => {
    const type = (event?.action?.type ?? "PUSH") as NavAction;
    const action: NavAction = ["PUSH", "REPLACE", "BACK", "FORWARD", "GO"].includes(type) ? type : "PUSH";
    state = recordNav(state, { index: indexOf(history), key: keyOf(history), action, now: Date.now(), lastInputAt });
    save();
  });
  if (typeof window !== "undefined") {
    window.addEventListener("pointerdown", markInput, true);
    window.addEventListener("keydown", markInput, true);
    window.addEventListener("wheel", markInput, { capture: true, passive: true });
    window.addEventListener("touchstart", markInput, { capture: true, passive: true });
  }
  unsubscribe = () => {
    stop();
    if (typeof window !== "undefined") {
      window.removeEventListener("pointerdown", markInput, true);
      window.removeEventListener("keydown", markInput, true);
      window.removeEventListener("wheel", markInput, true);
      window.removeEventListener("touchstart", markInput, true);
    }
    installed = null;
    unsubscribe = null;
  };
  return unsubscribe;
}

const routeExists = (router: RouterLike) => (path: string) => {
  try {
    const found = router.getMatchedRoutes?.(path);
    if (!found) return false;
    const [, raw, route] = found;
    return !!route && route.id !== "__root__" && !(route.path !== "/" && raw["**"]);
  } catch {
    return false;
  }
};

export const navSnapshot = (): NavState => state;

/** Is there anywhere for Back to go (false only at the building with no path). */
export function canGoBack(): boolean {
  const router = installed;
  if (!router) return typeof window !== "undefined" && window.location.pathname !== LANDING;
  return backTarget(state, { landing: LANDING, parentOf: (p) => parentChain(p, routeExists(router), LANDING) }).kind !== "none";
}

/** One press of Back. `fallback` = the page above this one when there is no path. */
export function goBack(fallback?: string | null): void {
  const router = installed;
  if (!router) {
    if (typeof window === "undefined") return;
    if (window.history.length > 1) window.history.back();
    else window.location.assign(fallback || LANDING);
    return;
  }
  const target = backTarget(state, { landing: LANDING, fallback, parentOf: (p) => parentChain(p, routeExists(router), LANDING) });
  if (target.kind === "go") router.history.go(target.delta);
  else if (target.kind === "replace") {
    const [pathname, search] = target.to.split("?");
    void router.navigate({
      to: pathname || LANDING,
      search: search ? Object.fromEntries(new URLSearchParams(search)) : undefined,
      replace: true,
    } as never);
  }
}

export type PushPlan =
  | { kind: "push"; resetScroll: boolean }
  | { kind: "replace"; resetScroll: boolean }
  | { kind: "go"; delta: number }
  | { kind: "back" };

/**
 * Decide how an in-app navigation to `pathname?search` is written to history,
 * so the Back path stays straight:
 *  - a redirect that fires right after the user came Back (before they touch
 *    anything) keeps going back instead of bouncing them forward;
 *  - a page already on the path behind the user is gone BACK to, not pushed;
 *  - an "up" link to a page above this one replaces this entry;
 *  - a change of only the query (pickers, tabs) never resets the scroll.
 */
export function planPush(pathname: string, search: string, opts: { replace?: boolean; state?: unknown } = {}): PushPlan {
  const current = installed ? pathOf(keyOf(installed.history)) : typeof window !== "undefined" ? window.location.pathname : "";
  const samePage = pathname === "." || navKey(pathname) === navKey(current);
  const resetScroll = !samePage;
  if (opts.replace) return { kind: "replace", resetScroll };
  if (!installed || opts.state !== undefined) return { kind: "push", resetScroll };
  const key = navKey(samePage ? current : pathname, search);
  if (key === keyOf(installed.history)) return { kind: "replace", resetScroll: false };
  if (!samePage && isBounce(state, Date.now(), lastInputAt)) return { kind: "back" };
  const delta = stepBackTo(state, key);
  if (delta !== null && delta < 0) return { kind: "go", delta };
  if (!samePage && isAncestorPath(pathname, current)) return { kind: "replace", resetScroll };
  return { kind: "push", resetScroll };
}

/** Tests only. */
export function __resetNavEngine(next: NavState = EMPTY_NAV, inputAt = 0) {
  unsubscribe?.();
  state = next;
  lastInputAt = inputAt;
}
