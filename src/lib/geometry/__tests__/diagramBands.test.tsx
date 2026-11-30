import { JSDOM } from "jsdom";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { placeComputedDiagram } from "@/lib/lessonnotes/ai/aiEditDiagrams";
import { buildDiagramPuzzle, withPuzzleSelection, type StampInstance } from "@/lib/geometry/diagramPuzzle";
import {
  BAND_ORIGIN, bandBoard, bandFrame, bandHeightPx, bandShiftEntries, bandSnapshot, bestSnapshot, freeBandRow,
  keepInsideBand, sanitizeDrawings, type DiagramDrawing,
} from "@/lib/geometry/diagramBands";
import { rowOverflowShift } from "@/lib/smartboard/rowReflow";
import type { GeometryScene } from "@/lib/geometry/scene";

const QUESTION = `A ship leaves port A and travels 12 km on a bearing of 045° to point B. It then changes direction and travels 9 km on a bearing of 135° to point C. Calculate (a) the direct distance AC, (b) the bearing of C from A.`;
const SOURCE = `${QUESTION}\n\nSolution\nAC = 15 km.\nBearing of AC = 082°.`;
const key = (id: string) => JSON.stringify([id]);
const lines = [key("seg_AB"), key("seg_BC"), key("seg_AC")];

function scene(): GeometryScene {
  const placed = placeComputedDiagram({ source: SOURCE, section: "solution", body: SOURCE.split(/\n\s*Solution\b/i)[1] ?? "" });
  return withPuzzleSelection(placed!.scene!, lines);
}

/** The original pieces, placed where the diagram has them. */
function solved(s: GeometryScene, shift = 0): StampInstance[] {
  return buildDiagramPuzzle(s, lines).pieces.map((piece, i) => ({
    iid: `${piece.id}#${i}`, piece: piece.id, x: piece.origin.x + shift, y: piece.origin.y, angle: 0,
  }));
}

describe("diagram band layout", () => {
  it("pushes its own row and every row below it down, and nothing above it", () => {
    const drawings: DiagramDrawing[] = [{ id: "d1", objId: "o", row: 5, instances: [] }];
    const entries = bandShiftEntries(drawings, { d1: 120 });
    expect(rowOverflowShift(4, entries)).toBe(0);
    expect(rowOverflowShift(5, entries)).toBe(120);
    expect(rowOverflowShift(9, entries)).toBe(120);
    // Moving the band lower lets the rows it passed move back up.
    const lower = bandShiftEntries([{ ...drawings[0], row: 8 }], { d1: 120 });
    expect(rowOverflowShift(6, lower)).toBe(0);
    expect(rowOverflowShift(8, lower)).toBe(120);
  });

  it("leaves no gap for a drawing with no height (closed and empty)", () => {
    expect(bandShiftEntries([{ id: "d1", objId: "o", row: 3, instances: [] }], {})).toEqual([]);
  });

  it("keeps each opening at its own row", () => {
    const drawings: DiagramDrawing[] = [{ id: "a", objId: "o", row: 4, instances: [] }];
    expect(freeBandRow(drawings, 4, 2, 20)).toBe(5);
    expect(freeBandRow(drawings, 4, 2, 20, "a")).toBe(4);
    expect(freeBandRow(drawings, -10, 2, 20)).toBe(2);
    expect(freeBandRow(drawings, 99, 2, 20)).toBe(20);
  });

  it("grows to hold a wide or tall piece, never moving its corner", () => {
    const s = scene();
    const empty = bandFrame(s, []);
    expect(empty.left).toBe(BAND_ORIGIN.x);
    expect(empty.top).toBe(BAND_ORIGIN.y);
    const [first] = solved(s);
    const far = bandFrame(s, [{ ...first, x: first.x + 900, y: first.y + 700 }]);
    expect(far.left).toBe(empty.left);
    expect(far.top).toBe(empty.top);
    expect(far.width).toBeGreaterThan(empty.width + 300);
    expect(far.height).toBeGreaterThan(empty.height + 300);
    expect(bandHeightPx(s, [{ ...first, y: first.y + 700 }], 40) % 40).toBe(0);
    expect(bandHeightPx(s, [{ ...first, y: first.y + 700 }], 40)).toBeGreaterThan(bandHeightPx(s, [], 40));
  });

  it("keeps a piece dropped past the top-left corner inside the band", () => {
    const s = scene();
    const piece = bandBoard(s).pieces[0];
    const pose = keepInsideBand(s, piece, { x: -500, y: -500, angle: 0 });
    expect(pose.x).toBeGreaterThan(-500);
    expect(pose.y).toBeGreaterThan(-500);
    const inside = { x: piece.origin.x, y: piece.origin.y, angle: 0 };
    expect(keepInsideBand(s, piece, inside)).toBe(inside);
  });
});

describe("grading several drawings", () => {
  it("grades the best drawing, so drawing again never loses marks", () => {
    const s = scene();
    const good = bandSnapshot(s, solved(s, 200));
    const partial = bandSnapshot(s, solved(s).slice(0, 1));
    expect(bestSnapshot([good, partial])).toBe(good);
    expect(bestSnapshot([partial, good])).toBe(good);
    expect(good.placements).toHaveLength(3);
  });

  it("keeps old one-copy attempts gradable", () => {
    const s = scene();
    const old = { scene: s, placements: solved(s).map((instance) => [instance.piece, { x: instance.x, y: instance.y, angle: 0 }] as [string, { x: number; y: number; angle: number }]) };
    expect(bestSnapshot([old])).toBe(old);
  });

  it("restores drawings from a saved board and drops anything malformed", () => {
    const restored = sanitizeDrawings({
      q1: [{ id: "d", objId: "o", row: 6.4, instances: [{ iid: "i", piece: "p", x: 1, y: 2, angle: 0 }, { iid: "bad", piece: "p", x: "1" }] }, { id: 3 }],
      q2: "nope",
    });
    expect(restored).toEqual({ q1: [{ id: "d", objId: "o", row: 6, instances: [{ iid: "i", piece: "p", x: 1, y: 2, angle: 0 }] }] });
    expect(sanitizeDrawings(undefined)).toEqual({});
  });
});

describe("DiagramBand", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    const dom = new JSDOM("<!doctype html><html><body></body></html>");
    for (const name of ["window", "document", "navigator", "HTMLElement", "Node", "MouseEvent", "KeyboardEvent", "DOMPoint"]) vi.stubGlobal(name, (dom.window as any)[name]);
    vi.stubGlobal("requestAnimationFrame", (callback: () => void) => setTimeout(callback, 0));
    vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

  it("opens as a clean band, places reusable pieces, deletes with the keyboard and closes to a plain drawing", async () => {
    const { DiagramBand } = await import("@/components/smartboard/DiagramPuzzle");
    const s = scene();
    let instances: StampInstance[] = [];
    const view = (open: boolean) => (
      <DiagramBand scene={s} open={open} instances={instances} height={bandHeightPx(s, instances, 40)} pitch={40}
        onChange={(next) => { instances = next; }} />
    );
    await act(async () => root.render(view(true)));
    const band = host.querySelector<HTMLElement>("[data-diagram-band]")!;
    expect(band).toBeTruthy();
    // Nothing but the two yellow lines and the drawing: no text, buttons, boxes or borders.
    expect(band.textContent).toBe("");
    expect(band.querySelectorAll("button")).toHaveLength(0);
    expect(band.querySelectorAll("[data-band-line]")).toHaveLength(2);
    expect(band.className).not.toMatch(/border|rounded/);
    expect(band.querySelector("svg")?.getAttribute("style") ?? "").not.toMatch(/dashed/);

    // The tray sits at the side, pieces only: no captions, no counters.
    const tray = document.body.querySelector<HTMLElement>("[data-diagram-tray]")!;
    expect(tray).toBeTruthy();
    expect(tray.className).toMatch(/fixed/);
    // Only the drawn marks themselves (a "045°" piece is text); no captions or counters.
    const captions = () => [...tray.childNodes].map((node) => [...node.childNodes]
      .filter((child) => child.nodeName.toLowerCase() !== "svg").map((child) => child.textContent).join("")).join("");
    expect(captions()).toBe("");
    expect(tray.textContent).not.toMatch(/Point A|North line|Line AB|×/);
    const lineAB = () => tray.querySelector<HTMLButtonElement>(`[data-tray-piece='${lines[0]}']`)!;
    for (let i = 0; i < 3; i++) {
      await act(async () => { lineAB().dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 })); });
      await act(async () => root.render(view(true)));
    }
    expect(instances).toHaveLength(3);
    expect(captions()).toBe("");
    expect(tray.textContent).not.toMatch(/×/);
    expect(lineAB()).toBeTruthy();
    expect(host.querySelectorAll("[data-puzzle-piece]")).toHaveLength(3);

    // The last placed copy is selected: Delete takes it off.
    const board = host.querySelector<SVGSVGElement>("svg[data-band-drawing]")!;
    await act(async () => { board.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true })); });
    await act(async () => root.render(view(true)));
    expect(instances).toHaveLength(2);

    // Closing hides the yellow lines and the tray; the drawing stays as it was.
    await act(async () => root.render(view(false)));
    expect(document.body.querySelector("[data-diagram-tray]")).toBeNull();
    expect(host.querySelectorAll("[data-band-line]")).toHaveLength(0);
    expect(host.querySelectorAll("[data-puzzle-piece]")).toHaveLength(2);
  });

  it("turns a drag on a yellow line into whole rows", async () => {
    const { DiagramBand } = await import("@/components/smartboard/DiagramPuzzle");
    const s = scene();
    const moves: [number, boolean][] = [];
    await act(async () => root.render(
      <DiagramBand scene={s} open instances={[]} height={160} pitch={40} onChange={() => {}} onBandDrag={(rows, done) => moves.push([rows, done])} />,
    ));
    const line = host.querySelector<HTMLElement>("[data-band-line='top']")!;
    const band = host.querySelector<HTMLElement>("[data-diagram-band]")!;
    const pointer = (type: string, clientY: number) => {
      const event = new MouseEvent(type, { bubbles: true, clientY, button: 0 });
      Object.defineProperty(event, "pointerId", { value: 1 });
      return event;
    };
    await act(async () => { line.dispatchEvent(pointer("pointerdown", 100)); });
    await act(async () => { band.dispatchEvent(pointer("pointermove", 185)); });
    await act(async () => { band.dispatchEvent(pointer("pointerup", 225)); });
    expect(moves).toEqual([[2, false], [3, true]]);
  });
});
