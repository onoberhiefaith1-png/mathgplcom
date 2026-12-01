import { describe, expect, it } from "vitest";
import {
  captureAnchor,
  readScrollMemory,
  restoreTarget,
  saveScrollMemory,
  scrollMemoryKey,
  type BlockBox,
  type ScrollMemory,
} from "../scrollMemory";

const memStore = (): Storage => {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: (k) => (m.has(k) ? m.get(k)! : null),
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => {
      m.delete(k);
    },
    setItem: (k, v) => {
      m.set(k, String(v));
    },
  };
};
const blocks = (n: number, h = 100, start = 0): BlockBox[] =>
  Array.from({ length: n }, (_, i) => ({ top: start + i * h, height: h }));

describe("scroll memory", () => {
  it("keys each lesson separately", () => {
    expect(scrollMemoryKey("lesson-note", "nb1", "sub1")).not.toBe(
      scrollMemoryKey("lesson-note", "nb1", "sub2"),
    );
    expect(scrollMemoryKey("lesson-note", "nb1", null)).toBe(
      "mathemagine.scroll:lesson-note:nb1:-",
    );
  });

  it("saves and reads back, rejecting junk", () => {
    const store = memStore();
    const m: ScrollMemory = {
      top: 4930,
      anchorIndex: 49,
      anchorOffset: 30,
      blockCount: 60,
      savedAt: 1,
    };
    saveScrollMemory("k", m, store);
    expect(readScrollMemory("k", store)).toEqual(m);
    store.setItem("bad", "{oops");
    expect(readScrollMemory("bad", store)).toBeNull();
    store.setItem("neg", JSON.stringify({ top: -5 }));
    expect(readScrollMemory("neg", store)).toBeNull();
    expect(readScrollMemory("missing", store)).toBeNull();
  });

  it("captures the block at the top of the view (e.g. question 50)", () => {
    expect(captureAnchor(4930, blocks(60))).toEqual({
      anchorIndex: 49,
      anchorOffset: 30,
    });
    expect(captureAnchor(0, blocks(60))).toEqual({
      anchorIndex: 0,
      anchorOffset: 0,
    });
    expect(captureAnchor(99999, blocks(3))).toEqual({
      anchorIndex: null,
      anchorOffset: 0,
    });
  });

  it("waits until the content has rendered before restoring", () => {
    const m: ScrollMemory = {
      top: 4930,
      anchorIndex: 49,
      anchorOffset: 30,
      blockCount: 60,
      savedAt: 1,
    };
    // Nothing yet, then a partial load: not yet.
    expect(restoreTarget(m, [], 600, 600)).toBeNull();
    expect(restoreTarget(m, blocks(20), 2000, 600)).toBeNull();
    // Fully rendered.
    expect(restoreTarget(m, blocks(60), 6000, 600)).toBe(4930);
  });

  it("lands on the same block when the layout above it shifted", () => {
    const m: ScrollMemory = {
      top: 4930,
      anchorIndex: 49,
      anchorOffset: 30,
      blockCount: 60,
      savedAt: 1,
    };
    // A toolbar above the content is 120px taller this time.
    expect(restoreTarget(m, blocks(60, 100, 120), 6120, 600)).toBe(
      120 + 4900 + 30,
    );
  });

  it("uses the raw offset without an anchor, once the page is tall enough", () => {
    const m: ScrollMemory = {
      top: 800,
      anchorIndex: null,
      anchorOffset: 0,
      blockCount: 0,
      savedAt: 1,
    };
    expect(restoreTarget(m, blocks(10), 1000, 600)).toBeNull();
    expect(restoreTarget(m, blocks(20), 2000, 600)).toBe(800);
  });
});
