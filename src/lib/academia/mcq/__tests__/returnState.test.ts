import { describe, expect, it } from "vitest";
import { isMcqReturn, safeReturnPath, saveMcqReturn, takeMcqReturn, withReturn } from "../returnState";

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };

describe("Back to the question", () => {
  it("restores the question and answers once", () => {
    const s = mem();
    saveMcqReturn("/mcq/p1", { idx: 4, answers: { 5: "B" } }, s, 1000);
    expect(takeMcqReturn("/mcq/p1", s, 2000)).toMatchObject({ idx: 4, answers: { 5: "B" } });
    expect(takeMcqReturn("/mcq/p1", s, 2000)).toBeNull();
  });
  it("ignores stale or broken state", () => {
    const s = mem();
    saveMcqReturn("/mcq/p1", { idx: 1, answers: {} }, s, 0);
    expect(takeMcqReturn("/mcq/p1", s, 7 * 3600 * 1000)).toBeNull();
    s.setItem("mcq-return:/mcq/p2", "{bad");
    expect(takeMcqReturn("/mcq/p2", s)).toBeNull();
  });
  it("adds a return address and only follows same-site paths", () => {
    expect(withReturn("/academia/practice/c/a?academia=x", "/academia/mcq/m")).toBe("/academia/practice/c/a?academia=x&return=%2Facademia%2Fmcq%2Fm");
    expect(safeReturnPath("//evil.com")).toBeNull();
    expect(safeReturnPath("/mcq/p")).toBe("/mcq/p");
    expect(isMcqReturn("/academia/mcq/m")).toBe(true);
    expect(isMcqReturn("/mcq/p1")).toBe(true);
    expect(isMcqReturn("/academia/activity/a")).toBe(false);
  });
});
