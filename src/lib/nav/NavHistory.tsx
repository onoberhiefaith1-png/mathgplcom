import { createContext, useContext, useEffect, useMemo, type ReactNode } from "react";
import { useRouter } from "@tanstack/react-router";
import { canGoBack, goBack, installNavEngine, type RouterLike } from "./navEngine";

type NavHistoryCtx = {
  canGoBack: () => boolean;
  /** One press of Back along the user's real path, ending at the building. */
  goBack: (fallback?: string) => void;
  /** Steps forward in browser history, when the user has gone back before. */
  goForward: () => void;
};

const Ctx = createContext<NavHistoryCtx | null>(null);

/**
 * Records the path the user walks (see lib/nav/backPath.ts). Every Back in
 * the app — the Back buttons, navigate(-1) and the always-visible Back —
 * reads the same path, so Back never loops, bounces or goes forward.
 */
export const NavHistoryProvider = ({ children }: { children: ReactNode }) => {
  const router = useRouter();
  useEffect(() => installNavEngine(router as unknown as RouterLike), [router]);
  const value = useMemo<NavHistoryCtx>(() => ({
    canGoBack,
    goBack: (fallback?: string) => goBack(fallback),
    goForward: () => router.history.forward(),
  }), [router]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
};

export const useNavHistory = (): NavHistoryCtx => {
  const v = useContext(Ctx);
  if (v) return v;
  // Outside the provider (tests, isolated widgets): the same engine, which
  // falls back to the browser when it was never installed.
  return { canGoBack, goBack: (fallback?: string) => goBack(fallback), goForward: () => window.history.forward() };
};
