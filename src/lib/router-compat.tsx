/**
 * Router-compat shim — bridges react-router-dom v6 call sites to
 * @tanstack/react-router without hand-rewriting every component.
 * This is the same load-bearing pattern used in Klar's dev-copy migration.
 */
import {
  useNavigate as tsNavigate,
  useLocation as tsLocation,
  useParams as tsParams,
  useSearch as tsSearch,
  useRouter,
  Link as TSLink,
  Navigate as TSNavigate,
  Outlet as TSOutlet,
} from "@tanstack/react-router";
import { useMemo, useCallback, forwardRef, type ComponentProps, type ReactNode } from "react";
import { currentViewAs, mapViewAsPath } from "@/lib/accounts/viewAsScope";
import { goBack as navGoBack, planPush } from "@/lib/nav/navEngine";

// ---------- shared URL parsing ----------

/**
 * While a Shared Workspace is being viewed read-only, in-app navigation is
 * folded back into the mirror so the viewer keeps seeing the other person's
 * pages instead of their own.
 */
function scopePath(pathname: string): string {
  const viewing = currentViewAs();
  return viewing ? mapViewAsPath(pathname, viewing.basePath) : pathname;
}

function parseTo(to: string): { pathname: string; search?: Record<string, string>; hash?: string } {
  const [beforeHash, hashStr] = (to ?? "").split("#");
  const [pathname, searchStr] = beforeHash.split("?");
  return {
    // react-router keeps the current path for search-only ("?a=1") and
    // hash-only ("#section") targets; TanStack's "." means current route.
    pathname: pathname ? scopePath(pathname) : ".",
    search: searchStr ? Object.fromEntries(new URLSearchParams(searchStr)) : undefined,
    hash: hashStr || undefined,
  };
}


// ---------- useNavigate ----------

type NavigateOptions = { replace?: boolean; state?: unknown };

type NavigateFn = {
  (to: string | number, options?: NavigateOptions): void;
  (delta: number): void;
};

export function useNavigate(): NavigateFn {
  const tsNav = tsNavigate();
  const router = useRouter();
  return useCallback((to: string | number, options?: NavigateOptions) => {
    if (typeof to === "number") {
      // navigate(-1) is a Back press: it follows the one Back path (no
      // bouncing, no leaving the site, ends at the building).
      if (to === -1) navGoBack();
      else router.history.go(to);
      return;
    }
    const { pathname, search, hash } = parseTo(to);
    const searchStr = search ? `?${new URLSearchParams(search).toString()}` : "";
    const plan = planPush(pathname, searchStr, options);
    if (plan.kind === "back") { navGoBack(); return; }
    if (plan.kind === "go") { router.history.go(plan.delta); return; }
    tsNav({
      to: pathname,
      search: search as never,
      hash,
      state: options?.state as never,
      replace: plan.kind === "replace",
      // Only a new page starts at the top; a query change keeps the screen still.
      resetScroll: plan.resetScroll,
    } as never);
  }, [tsNav, router]) as NavigateFn;
}

// ---------- useLocation ----------

export function useLocation() {
  const loc = tsLocation();
  return useMemo(
    () => ({
      pathname: loc.pathname,
      search: loc.searchStr ? `?${loc.searchStr}` : "",
      hash: loc.hash ?? "",
      state: (loc.state ?? null) as unknown,
      key: loc.pathname + (loc.searchStr ?? ""),
    }),
    [loc.pathname, loc.searchStr, loc.hash, loc.state],
  );
}

// ---------- useParams ----------

export function useParams<T extends Record<string, string | undefined> = Record<string, string | undefined>>(): T {
  return tsParams({ strict: false } as never) as T;
}


// ---------- useSearchParams (react-router-dom compat) ----------

export function useSearchParams(): [URLSearchParams, (init: URLSearchParams | Record<string, string> | ((prev: URLSearchParams) => URLSearchParams), opts?: { replace?: boolean }) => void] {
  const loc = tsLocation();
  const nav = tsNavigate();
  const router = useRouter();
  const params = useMemo(() => new URLSearchParams(loc.searchStr ?? ""), [loc.searchStr]);
  const setParams = useCallback(
    (
      init: URLSearchParams | Record<string, string> | ((prev: URLSearchParams) => URLSearchParams),
      opts?: { replace?: boolean },
    ) => {
      // Functional updaters read the router's live location, not the render
      // snapshot — react-router passes call-time params, and chained updates
      // within one tick must see each other's writes.
      const live = router.state.location;
      const current = new URLSearchParams(live.searchStr ?? "");
      const next =
        typeof init === "function"
          ? init(current)
          : init instanceof URLSearchParams
            ? init
            : new URLSearchParams(init);
      const searchObj: Record<string, string> = {};
      next.forEach((v, k) => { searchObj[k] = v; });
      const plan = planPush(live.pathname, next.toString() ? `?${next.toString()}` : "", { replace: opts?.replace });
      if (plan.kind === "go") { router.history.go(plan.delta); return; }
      // A query change (a picker, a tab, a toggle) never scrolls the page.
      nav({ to: live.pathname, search: searchObj as never, replace: plan.kind === "replace", resetScroll: false } as never);
    },
    [nav, router],
  );
  return [params, setParams];
}

// ---------- Link ----------

type LinkProps = Omit<ComponentProps<typeof TSLink>, "to"> & {
  to: string;
  replace?: boolean;
  state?: unknown;
  children?: ReactNode;
};

export const Link = forwardRef<HTMLAnchorElement, LinkProps>(function Link(
  { to, replace, state, children, ...rest },
  ref,
) {
  const { pathname, search, hash } = parseTo(to);
  return (
    <TSLink
      ref={ref as never}
      to={pathname as never}
      search={search as never}
      hash={hash}
      replace={replace}
      state={state as never}
      {...((rest ?? {}) as Record<string, unknown>)}
    >
      {children}
    </TSLink>
  );
});


// ---------- Navigate ----------

export function Navigate({ to, replace, state }: { to: string; replace?: boolean; state?: unknown }) {
  const { pathname, search, hash } = parseTo(to);
  return <TSNavigate to={pathname as never} search={search as never} hash={hash} state={state as never} replace={replace} />;
}

// ---------- Outlet ----------

export const Outlet = TSOutlet;

// ---------- NavLink (minimal) ----------

export const NavLink = Link;

// ---------- useNavigationType (react-router-dom compat) ----------

import { useEffect as rcUseEffect, useState as rcUseState } from "react";

type NavigationType = "PUSH" | "POP" | "REPLACE";

export function useNavigationType(): NavigationType {
  const router = useRouter();
  const [navType, setNavType] = rcUseState<NavigationType>("PUSH");
  rcUseEffect(() => {
    return router.history.subscribe((event: unknown) => {
      const t = (event as { action?: { type?: string } }).action?.type;
      if (t === "PUSH") setNavType("PUSH");
      else if (t === "REPLACE") setNavType("REPLACE");
      else if (t === "BACK" || t === "FORWARD" || t === "GO") setNavType("POP");
    });
  }, [router]);
  return navType;
}
