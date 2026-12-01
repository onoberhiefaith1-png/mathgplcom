// @vitest-environment jsdom
// NB-8: leaving a 50-question note for Floating and coming back opens it on
// the same question, even while the note is still loading.
import { beforeEach, describe, expect, it } from "vitest";
import {
  captureNotePosition, readNotePosition, restoreNotePosition, saveNotePosition, targetScrollTop,
} from "../notePosition";

const ROW = 400; // px per question

/** A scrolling note whose questions render in batches (async content). */
function note(rendered: number) {
  const el = document.createElement("div");
  let top = 0;
  Object.defineProperty(el, "scrollTop", { get: () => top, set: (v: number) => { top = Math.max(0, Math.min(v, el.scrollHeight - el.clientHeight)); }, configurable: true });
  Object.defineProperty(el, "clientHeight", { get: () => 800, configurable: true });
  Object.defineProperty(el, "scrollHeight", { get: () => el.querySelectorAll(".section-heading-wrapper").length * ROW + 200, configurable: true });
  el.getBoundingClientRect = () => ({ top: 0 } as DOMRect);
  const add = (n: number) => {
    const have = el.querySelectorAll(".section-heading-wrapper").length;
    for (let i = have; i < n; i += 1) {
      const h = document.createElement("div");
      h.className = "section-heading-wrapper";
      h.textContent = `Question ${i + 1}`;
      h.getBoundingClientRect = () => ({ top: i * ROW - top } as DOMRect);
      el.appendChild(h);
    }
  };
  add(rendered);
  document.body.appendChild(el);
  return { el, add };
}

beforeEach(() => { sessionStorage.clear(); document.body.innerHTML = ""; });

describe("lesson note return position (NB-8)", () => {
  it("remembers the question Floating was opened on", () => {
    const { el } = note(50);
    el.scrollTop = 36 * ROW - 120;
    const heading = el.querySelectorAll(".section-heading-wrapper")[36];
    saveNotePosition("nb", captureNotePosition(el, heading));
    const saved = readNotePosition("nb")!;
    expect(saved.anchor).toMatchObject({ index: 36, text: "Question 37", offset: 120 });
    expect(saved.pinned).toBe(true);
  });

  it("returns to that question once the note has loaded, and holds it while more loads", () => {
    const first = note(50);
    first.el.scrollTop = 36 * ROW - 120;
    saveNotePosition("nb", captureNotePosition(first.el, first.el.querySelectorAll(".section-heading-wrapper")[36]));
    document.body.innerHTML = "";

    // Back on the note: only 10 questions rendered yet, scrolled to the top.
    const back = note(10);
    const frames: (() => void)[] = [];
    let clock = 0;
    restoreNotePosition(back.el, readNotePosition("nb")!, { frame: (cb) => frames.push(cb), cancelFrame: () => {}, now: () => clock, timeoutMs: 5000 });
    expect(back.el.scrollTop).toBe(0); // question 37 not rendered yet: wait, do not guess
    back.add(50); // the rest of the note arrives
    clock = 100;
    frames.shift()!();
    const q37 = back.el.querySelectorAll(".section-heading-wrapper")[36];
    expect(q37.getBoundingClientRect().top).toBe(120); // same question, same place on screen
  });

  it("stops as soon as the teacher scrolls herself", () => {
    const { el } = note(50);
    const frames: (() => void)[] = [];
    restoreNotePosition(el, { scrollTop: 0, anchor: { index: 20, text: "Question 21", offset: 0 }, savedAt: 0 }, { frame: (cb) => frames.push(cb), cancelFrame: () => {}, now: () => 0 });
    expect(el.scrollTop).toBe(20 * ROW);
    el.dispatchEvent(new Event("wheel"));
    el.scrollTop = 5;
    frames.shift()?.();
    expect(el.scrollTop).toBe(5);
  });

  it("finds the question by its text when questions were added above it", () => {
    const { el } = note(50);
    expect(targetScrollTop(el, { scrollTop: 0, anchor: { index: 30, text: "Question 33", offset: 0 }, savedAt: 0 })).toBe(32 * ROW);
  });
});
