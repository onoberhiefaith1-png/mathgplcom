// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, useRef, useState, useEffect } from "react";
import { setupDom } from "@/test/domRender";
import { useScrollMemory } from "../useScrollMemory";
import {
  readScrollMemory,
  saveScrollMemory,
  scrollMemoryKey,
} from "@/lib/nav/scrollMemory";

const BLOCK_H = 100;
const VIEW_H = 600;

/**
 * jsdom has no layout, so give the scroller and its blocks a simple geometry:
 * block i sits at i * 100px; the scroller is 600px tall.
 */
function fakeLayout(scroller: HTMLElement) {
  let top = 0;
  Object.defineProperty(scroller, "scrollTop", {
    get: () => top,
    set: (v: number) => {
      top = Math.max(
        0,
        Math.min(v, Math.max(0, scroller.scrollHeight - VIEW_H)),
      );
    },
    configurable: true,
  });
  Object.defineProperty(scroller, "clientHeight", {
    get: () => VIEW_H,
    configurable: true,
  });
  Object.defineProperty(scroller, "scrollHeight", {
    get: () =>
      Math.max(VIEW_H, scroller.querySelectorAll(".block").length * BLOCK_H),
    configurable: true,
  });
  scroller.getBoundingClientRect = () =>
    ({
      top: 0,
      bottom: VIEW_H,
      left: 0,
      right: 800,
      width: 800,
      height: VIEW_H,
      x: 0,
      y: 0,
      toJSON() {},
    }) as DOMRect;
  const proto = window.HTMLElement.prototype as HTMLElement;
  const original = proto.getBoundingClientRect;
  proto.getBoundingClientRect = function (this: HTMLElement) {
    if (this.classList?.contains("block")) {
      const i = Array.from(this.parentElement!.children).indexOf(this);
      const y = i * BLOCK_H - top;
      return {
        top: y,
        bottom: y + BLOCK_H,
        left: 0,
        right: 800,
        width: 800,
        height: BLOCK_H,
        x: 0,
        y,
        toJSON() {},
      } as DOMRect;
    }
    return original.call(this);
  };
  return () => {
    proto.getBoundingClientRect = original;
  };
}

let restoreLayout: (() => void) | null = null;
let dom: ReturnType<typeof setupDom> | null = null;

function setup() {
  dom = setupDom();
  const store = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  });
  Object.defineProperty(window, "sessionStorage", {
    value: globalThis.sessionStorage,
    configurable: true,
  });
  vi.stubGlobal(
    "MutationObserver",
    (window as unknown as { MutationObserver: typeof MutationObserver })
      .MutationObserver,
  );
  vi.stubGlobal("ResizeObserver", undefined);
  vi.stubGlobal(
    "requestAnimationFrame",
    (cb: FrameRequestCallback) =>
      setTimeout(() => cb(0), 0) as unknown as number,
  );
  vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
  return dom;
}

afterEach(async () => {
  restoreLayout?.();
  restoreLayout = null;
  await dom?.cleanup();
  dom = null;
});

const KEY = scrollMemoryKey("lesson-note", "nb-1", "sub-1");

/** A lesson note whose 60 questions arrive after `delay` ms (like the editor loading). */
function LessonNote({
  delay,
  onScroller,
}: {
  delay: number;
  onScroller: (el: HTMLElement) => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [count, setCount] = useState(0);
  useEffect(() => {
    const t = setTimeout(() => setCount(60), delay);
    return () => clearTimeout(t);
  }, [delay]);
  useScrollMemory(ref, KEY, { blockSelector: ".doc > .block" });
  return (
    <div
      ref={(el) => {
        ref.current = el;
        if (el) onScroller(el);
      }}
      style={{ overflowY: "auto" }}
    >
      <div className="doc">
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className="block">
            Question {i + 1}
          </div>
        ))}
      </div>
    </div>
  );
}

describe("useScrollMemory (lesson notes)", () => {
  it("restores question 50 after the note remounts and loads its content late", async () => {
    const d = setup();
    saveScrollMemory(KEY, {
      top: 4930,
      anchorIndex: 49,
      anchorOffset: 30,
      blockCount: 60,
      savedAt: 1,
    });
    let scroller: HTMLElement | null = null;
    await d.render(
      <LessonNote
        delay={50}
        onScroller={(el) => {
          if (!scroller) {
            scroller = el;
            restoreLayout = fakeLayout(el);
          }
        }}
      />,
    );
    expect(scroller!.scrollTop).toBe(0); // nothing rendered yet
    await act(async () => {
      await new Promise((r) => setTimeout(r, 120));
    });
    expect(scroller!.scrollTop).toBe(4930);
    const firstVisible = Array.from(scroller!.querySelectorAll(".block")).find(
      (b) => b.getBoundingClientRect().bottom > 0,
    );
    expect(firstVisible?.textContent).toBe("Question 50");
  });

  it("remembers where the teacher scrolled, per lesson", async () => {
    const d = setup();
    let scroller: HTMLElement | null = null;
    await d.render(
      <LessonNote
        delay={0}
        onScroller={(el) => {
          if (!scroller) {
            scroller = el;
            restoreLayout = fakeLayout(el);
          }
        }}
      />,
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    await act(async () => {
      scroller!.scrollTop = 2450;
      scroller!.dispatchEvent(new window.Event("scroll"));
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(readScrollMemory(KEY)).toMatchObject({
      top: 2450,
      anchorIndex: 24,
      anchorOffset: 50,
      blockCount: 60,
    });
    expect(
      readScrollMemory(scrollMemoryKey("lesson-note", "nb-1", "sub-2")),
    ).toBeNull();
  });

  it("stops restoring as soon as the teacher scrolls or taps", async () => {
    const d = setup();
    saveScrollMemory(KEY, {
      top: 4930,
      anchorIndex: 49,
      anchorOffset: 30,
      blockCount: 60,
      savedAt: 1,
    });
    let scroller: HTMLElement | null = null;
    await d.render(
      <LessonNote
        delay={80}
        onScroller={(el) => {
          if (!scroller) {
            scroller = el;
            restoreLayout = fakeLayout(el);
          }
        }}
      />,
    );
    await act(async () => {
      window.dispatchEvent(new window.Event("wheel"));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 150));
    });
    expect(scroller!.scrollTop).toBe(0);
  });
});
