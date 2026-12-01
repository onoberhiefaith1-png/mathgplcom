// NB-8: Back retraces the exact path, one step per press, never loops or
// goes forward, and repeated presses end at the building ("/").
import { describe, expect, it } from "vitest";
import {
  EMPTY_NAV, backPath, backTarget, isAncestorPath, isBounce, navKey, parentChain, recordNav, stepBackTo,
  type NavAction, type NavState,
} from "../backPath";
import { popView, pushView } from "../viewTrail";

const ROUTES = new Set(["/academia", "/academia/session/s1", "/student", "/lesson-notes", "/game"]);
const exists = (p: string) => ROUTES.has(p);

/** A browser tab: real history entries plus the recorded Back path. */
class Tab {
  entries: string[] = [];
  index = -1;
  nav: NavState = EMPTY_NAV;
  now = 1_000;
  input = 0;
  private record(action: NavAction) {
    this.now += 10;
    this.nav = recordNav(this.nav, { index: this.index, key: this.entries[this.index], action, now: this.now, lastInputAt: this.input });
  }
  /** The user clicks something that opens `key` (or a page pushes it by itself). */
  open(key: string, byUser = true) {
    if (byUser) this.input = (this.now += 5);
    this.entries.length = this.index + 1;
    this.entries.push(navKey(...(key.split("?") as [string, string?])));
    this.index += 1;
    this.record("PUSH");
  }
  replace(key: string) {
    this.entries[this.index] = navKey(...(key.split("?") as [string, string?]));
    this.record("REPLACE");
  }
  go(delta: number) {
    this.index += delta;
    this.record(delta === -1 ? "BACK" : "GO");
  }
  get here() { return this.entries[this.index]; }
  /** One press of the app's Back. */
  back() {
    this.input = (this.now += 5);
    const t = backTarget(this.nav, { landing: "/", parentOf: (p) => parentChain(p, exists) });
    if (t.kind === "go") this.go(t.delta);
    else if (t.kind === "replace") this.replace(t.to);
    return t.kind;
  }
  /** Press Back until it has nowhere to go; the pages visited on the way. */
  backToTheEnd(limit = 30) {
    const seen: string[] = [];
    for (let i = 0; i < limit; i += 1) {
      if (this.back() === "none") return seen;
      seen.push(this.here);
    }
    throw new Error(`Back never ended: ${seen.join(" → ")}`);
  }
}

describe("Back path (NB-8)", () => {
  it("retraces Faith's Academia path step by step and ends at the building", () => {
    const tab = new Tab();
    tab.open("/");
    tab.open("/academia");
    tab.open("/academia?class=c1");
    tab.open("/academia?class=c1&subject=m");
    tab.open("/academia/session/s1");
    tab.open("/academia/activity/a1");
    tab.open("/game/play/g1?academia=a1&classId=k");
    expect(tab.backToTheEnd()).toEqual([
      "/academia/activity/a1",
      "/academia/session/s1",
      "/academia?class=c1&subject=m",
      "/academia?class=c1",
      "/academia",
      "/",
    ]);
  });

  it("never bounces: a Back button wired to a fixed page goes BACK to it", () => {
    const tab = new Tab();
    tab.open("/");
    tab.open("/academia");
    tab.open("/academia/session/s1");
    tab.open("/academia/activity/a1");
    // The old top-bar Back pushed the Session page — now it steps back to it.
    const delta = stepBackTo(tab.nav, navKey("/academia/session/s1"));
    expect(delta).toBe(-1);
    tab.go(delta!);
    expect(tab.backToTheEnd()).toEqual(["/academia", "/"]);
  });

  it("even pages that were pushed twice never form a loop", () => {
    const tab = new Tab();
    tab.open("/");
    tab.open("/academia/session/s1");
    tab.open("/academia/activity/a1");
    tab.open("/academia/session/s1"); // an old-style Back that pushed
    tab.open("/academia/activity/a1");
    const visited = tab.backToTheEnd();
    expect(visited).toEqual(["/academia/session/s1", "/"]);
    expect(new Set(visited).size).toBe(visited.length);
  });

  it("a quick toggle between two views does not add steps or bounce", () => {
    const tab = new Tab();
    tab.open("/");
    tab.open("/student");
    for (let i = 0; i < 5; i += 1) { tab.open("/student?view=board"); tab.open("/student?view=video"); }
    const visited = tab.backToTheEnd();
    expect(visited).toEqual(["/student?view=board", "/student", "/"]);
  });

  it("skips a gate that pushed straight through before the user touched it", () => {
    const tab = new Tab();
    tab.open("/");
    tab.open("/student");                                    // clicked
    tab.open("/student/schools/s9/dashboard", false);        // the gate pushed it
    expect(tab.backToTheEnd()).toEqual(["/"]);
  });

  it("knows a page that pushes the user forward right after they came Back (bounce)", () => {
    const tab = new Tab();
    tab.open("/");
    tab.open("/student");
    tab.open("/student/x");
    tab.input = tab.now; // pressed the browser Back
    tab.go(-1);
    expect(isBounce(tab.nav, tab.now + 100, tab.input)).toBe(true);
    expect(isBounce(tab.nav, tab.now + 100, tab.now + 50)).toBe(false); // touched the page first
  });

  it("a page opened directly climbs its parents to the building, replacing as it goes", () => {
    const tab = new Tab();
    tab.open("/academia/session/s1/edit");
    expect(tab.backToTheEnd()).toEqual(["/academia/session/s1", "/academia", "/"]);
    expect(tab.entries).toHaveLength(1); // nothing pushed on the way up
    expect(tab.back()).toBe("none");
  });

  it("an up-link to a parent page is recognised", () => {
    expect(isAncestorPath("/academia", "/academia/session/s1")).toBe(true);
    expect(isAncestorPath("/academia/session", "/academia/sessions")).toBe(false);
    expect(isAncestorPath("/", "/academia")).toBe(false);
    expect(parentChain("/game/play/g1", exists)).toBe("/game");
  });

  it("one spelling per query (router JSON quotes, key order)", () => {
    expect(navKey("/a/", '?b=%222%22&a=1')).toBe(navKey("/a", "?a=1&b=2"));
  });

  it("loop-erased path keeps only real steps", () => {
    const tab = new Tab();
    tab.open("/"); tab.open("/a"); tab.open("/b"); tab.open("/a"); tab.open("/c");
    expect(backPath(tab.nav).map((i) => tab.entries[i])).toEqual(["/", "/a", "/c"]);
  });
});

describe("Academia app view trail (NB-8)", () => {
  const key = (v: string) => v;
  it("retraces views, erases loops and ends at home", () => {
    let t = ["home"];
    for (const v of ["schools", "school:1", "session:9", "activity:3", "session:9", "activity:4"]) t = pushView(t, v, key);
    expect(t).toEqual(["home", "schools", "school:1", "session:9", "activity:4"]);
    const seen: string[] = [];
    while (t.length > 1) { t = popView(t, () => null); seen.push(t[t.length - 1]); }
    expect(seen).toEqual(["session:9", "school:1", "schools", "home"]);
  });
  it("tab switches back and forth add no steps", () => {
    let t = ["home"];
    for (let i = 0; i < 4; i += 1) { t = pushView(t, "history", key); t = pushView(t, "home", key); }
    expect(t).toEqual(["home"]);
  });
  it("a view with nothing behind it goes to its parent", () => {
    expect(popView(["activity"], (v) => (v === "activity" ? "session" : null))).toEqual(["session"]);
    expect(popView(["home"], () => null)).toEqual(["home"]);
  });
});
