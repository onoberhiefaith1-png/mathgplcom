import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import FreeWriteLayer, { type FreeLineMap } from "../FreeWriteLayer";
import { JSDOM } from "jsdom";
import type { Row } from "@/lib/smartboard/mathTree";
import { getGrid } from "@/lib/smartboard/grid";

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>");
  for (const key of ["window", "document", "navigator", "HTMLElement", "Node"]) {
    vi.stubGlobal(key, (dom.window as any)[key]);
  }
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("ResizeObserver", class {
    cb: ResizeObserverCallback;
    constructor(cb: ResizeObserverCallback) { this.cb = cb; }
    observe() {}
    disconnect() {}
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const token = (text: string): Row => text.split("").map((ch) => ({ kind: "char" as const, ch }));

describe("FreeWriteLayer line measurement", () => {
  it("does not re-measure every line just because onMeasure is a new function", async () => {
    const lines: FreeLineMap = {};
    for (let i = 0; i < 14; i++) lines[i] = token(`log_${i}`);
    const counts = { first: 0, second: 0 };
    const first = vi.fn((line: number, w: number, h: number) => { counts.first += 1; });
    const grid = getGrid(1, 1, 1, 1);
    await act(async () => root.render(
      <FreeWriteLayer lines={lines} grid={grid} activeLine={13} cursor={{ path: [], index: 0 }}
        caretColor="#000" placeholderColor="#999" onCursorChange={() => undefined} onMeasure={first} />,
    ));
    const afterMount = first.mock.calls.length;
    expect(afterMount).toBe(14);
    const second = vi.fn((line: number, w: number, h: number) => { counts.second += 1; });
    await act(async () => root.render(
      <FreeWriteLayer lines={lines} grid={grid} activeLine={13} cursor={{ path: [], index: 0 }}
        caretColor="#000" placeholderColor="#999" onCursorChange={() => undefined} onMeasure={second} />,
    ));
    // Same rows, only the callback identity changed — do not re-observe / re-measure all 14 lines.
    expect(second.mock.calls.length).toBe(0);
    expect(first.mock.calls.length).toBe(afterMount);
  });
});
