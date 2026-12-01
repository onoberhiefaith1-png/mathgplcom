/**
 * Keep and restore a scroll position per key (sessionStorage) for a page whose
 * content mounts or loads asynchronously, e.g. a lesson note: the teacher
 * scrolls to question 50, opens Floating or another page, and on return lands
 * on question 50 again rather than the top.
 *
 * Restoring waits until the content has rendered (observing size and DOM
 * changes) and stops as soon as the teacher scrolls, taps or types, so it
 * never fights them.
 */
import { useEffect, useRef, type RefObject } from "react";
import {
  captureAnchor,
  readScrollMemory,
  restoreTarget,
  saveScrollMemory,
  type BlockBox,
} from "@/lib/nav/scrollMemory";

type Options = {
  /** Selector for the content blocks inside the scroller (document order). */
  blockSelector: string;
  /** Turn on once the content is mounting (e.g. the editor exists). */
  ready?: boolean;
  /** Give up restoring after this long (ms). */
  timeoutMs?: number;
};

/** The element that actually scrolls: the container, or the page itself. */
function scrollerOf(el: HTMLElement): HTMLElement {
  const style = window.getComputedStyle(el);
  const scrolls =
    /(auto|scroll)/.test(style.overflowY) &&
    el.scrollHeight > el.clientHeight + 1;
  return scrolls
    ? el
    : ((document.scrollingElement as HTMLElement | null) ??
        document.documentElement);
}

function blockBoxes(
  scroller: HTMLElement,
  container: HTMLElement,
  selector: string,
): BlockBox[] {
  const pageScroller =
    scroller === document.scrollingElement ||
    scroller === document.documentElement;
  const originTop = pageScroller ? 0 : scroller.getBoundingClientRect().top;
  const scrollTop = scroller.scrollTop;
  return Array.from(container.querySelectorAll<HTMLElement>(selector)).map(
    (node) => {
      const r = node.getBoundingClientRect();
      return { top: r.top - originTop + scrollTop, height: r.height };
    },
  );
}

export function useScrollMemory(
  containerRef: RefObject<HTMLElement | null>,
  key: string | null,
  { blockSelector, ready = true, timeoutMs = 8000 }: Options,
) {
  const restoring = useRef(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!key || !ready || !container || typeof window === "undefined") return;

    let raf = 0;
    let stopped = false;
    const memory = readScrollMemory(key);
    restoring.current = !!memory && memory.top > 0;

    const save = () => {
      // Never record while restoring, or from a detached (unmounting) page.
      if (restoring.current || !container.isConnected) return;
      const scroller = scrollerOf(container);
      const top = scroller.scrollTop;
      const blocks = blockBoxes(scroller, container, blockSelector);
      saveScrollMemory(key, {
        top,
        ...captureAnchor(top, blocks),
        blockCount: blocks.length,
        savedAt: Date.now(),
      });
    };
    const onScroll = () => {
      if (raf) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        save();
      });
    };

    // ---- restore once the content is there ----
    const stopRestore = () => {
      if (!restoring.current) return;
      restoring.current = false;
      observer?.disconnect();
      mutations?.disconnect();
      window.clearTimeout(timer);
    };
    const tryRestore = () => {
      if (!restoring.current || !memory || stopped) return;
      const scroller = scrollerOf(container);
      const blocks = blockBoxes(scroller, container, blockSelector);
      const target = restoreTarget(
        memory,
        blocks,
        scroller.scrollHeight,
        scroller.clientHeight,
      );
      if (target == null) return;
      scroller.scrollTop = target;
      // Done when the scroller actually holds the target (layout settled).
      if (Math.abs(scroller.scrollTop - target) <= 2) {
        restoring.current = false;
        observer?.disconnect();
        mutations?.disconnect();
        window.clearTimeout(timer);
        save();
      }
    };
    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(tryRestore)
        : null;
    const mutations =
      typeof MutationObserver !== "undefined"
        ? new MutationObserver(tryRestore)
        : null;
    const timer = window.setTimeout(stopRestore, timeoutMs);
    if (restoring.current) {
      observer?.observe(container);
      const inner = container.firstElementChild;
      if (inner) observer?.observe(inner);
      mutations?.observe(container, { childList: true, subtree: true });
      tryRestore();
    }

    // The teacher taking over cancels the restore.
    const userTookOver = () => stopRestore();
    const opts: AddEventListenerOptions = { passive: true, capture: true };
    window.addEventListener("wheel", userTookOver, opts);
    window.addEventListener("touchstart", userTookOver, opts);
    window.addEventListener("keydown", userTookOver, opts);
    window.addEventListener("pointerdown", userTookOver, opts);
    container.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pagehide", save);

    return () => {
      stopped = true;
      if (raf) window.cancelAnimationFrame(raf);
      if (!restoring.current) save();
      restoring.current = false;
      observer?.disconnect();
      mutations?.disconnect();
      window.clearTimeout(timer);
      window.removeEventListener("wheel", userTookOver, opts);
      window.removeEventListener("touchstart", userTookOver, opts);
      window.removeEventListener("keydown", userTookOver, opts);
      window.removeEventListener("pointerdown", userTookOver, opts);
      container.removeEventListener("scroll", onScroll);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pagehide", save);
    };
  }, [containerRef, key, ready, blockSelector, timeoutMs]);
}
