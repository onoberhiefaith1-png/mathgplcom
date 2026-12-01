// @vitest-environment jsdom
// NB-8: how in-app navigations are written to history — pickers never scroll,
// fixed Back buttons go back, up-links replace.
import { afterEach, describe, expect, it } from "vitest";
import { __resetNavEngine, goBack, installNavEngine, planPush, type RouterLike } from "../navEngine";

function fakeRouter(start: string) {
  const entries = [start];
  let index = 0;
  const subs = new Set<(e: { action: { type: string } }) => void>();
  const loc = () => {
    const [pathname, search = ""] = entries[index].split("?");
    return { pathname, search: search ? `?${search}` : "", state: { __TSR_index: index } };
  };
  const notify = (type: string) => subs.forEach((cb) => cb({ action: { type } }));
  const router = {
    calls: [] as unknown[],
    history: {
      get location() { return loc(); },
      subscribe: (cb: (e: { action: { type: string } }) => void) => { subs.add(cb); return () => subs.delete(cb); },
      go: (n: number) => { index += n; notify(n === -1 ? "BACK" : "GO"); },
    },
    getMatchedRoutes: (p: string) => [[], {}, ["/academia", "/"].includes(p) ? { id: p, path: p } : undefined] as never,
    navigate: (o: { to: string; replace?: boolean }) => { router.calls.push(o); if (o.replace) entries[index] = o.to; else { entries.length = index + 1; entries.push(o.to); index += 1; } notify(o.replace ? "REPLACE" : "PUSH"); },
    push: (to: string) => { window.dispatchEvent(new Event("pointerdown")); entries.length = index + 1; entries.push(to); index += 1; notify("PUSH"); },
    get here() { return entries[index]; },
  };
  return router;
}

afterEach(() => { __resetNavEngine(); sessionStorage.clear(); });

describe("planPush (NB-8)", () => {
  it("a picker / query change keeps the screen still", () => {
    const r = fakeRouter("/academia");
    installNavEngine(r as unknown as RouterLike);
    expect(planPush("/academia", "?class=c1")).toEqual({ kind: "push", resetScroll: false });
    expect(planPush(".", "?class=c1")).toEqual({ kind: "push", resetScroll: false });
    expect(planPush("/academia/session/s1", "")).toEqual({ kind: "push", resetScroll: true });
  });

  it("a fixed Back target already behind the user is gone back to", () => {
    const r = fakeRouter("/");
    installNavEngine(r as unknown as RouterLike);
    r.push("/academia"); r.push("/academia/session/s1"); r.push("/academia/activity/a1");
    expect(planPush("/academia/session/s1", "")).toEqual({ kind: "go", delta: -1 });
  });

  it("an up-link replaces instead of stacking a loop", () => {
    const r = fakeRouter("/academia/session/s1");
    installNavEngine(r as unknown as RouterLike);
    expect(planPush("/academia", "")).toEqual({ kind: "replace", resetScroll: true });
  });

  it("Back from a page opened directly climbs to the building without pushing", () => {
    const r = fakeRouter("/academia/session/s1");
    installNavEngine(r as unknown as RouterLike);
    goBack();
    expect(r.here).toBe("/academia");
    goBack();
    expect(r.here).toBe("/");
    expect(r.calls.every((c) => (c as { replace?: boolean }).replace)).toBe(true);
  });
});
