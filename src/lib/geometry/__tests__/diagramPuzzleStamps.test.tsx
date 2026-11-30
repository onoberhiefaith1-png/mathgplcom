import { JSDOM } from "jsdom";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GeometryDiagram } from "@/components/lessonnotes/GeometryDiagram";
import { placeComputedDiagram } from "@/lib/lessonnotes/ai/aiEditDiagrams";
import {
  assignStampInstances, buildDiagramPuzzle, evaluatePuzzleJoints, gradeDiagramPuzzle, instancesFromPlacements,
  puzzleChoices, resolveOwnerId, snapStamp, stampPieceIds, transform, withPuzzleGroups, withPuzzleSelection,
  type StampInstance,
} from "@/lib/geometry/diagramPuzzle";
import type { GeometryScene } from "@/lib/geometry/scene";

const QUESTION = `A ship leaves port A and travels 12 km on a bearing of 045° to point B. It then changes direction and travels 9 km on a bearing of 135° to point C. Calculate (a) the direct distance AC, (b) the bearing of C from A.`;
const SOURCE = `${QUESTION}\n\nSolution\nAC = 15 km.\nBearing of AC = 082°.`;

function bearings(): GeometryScene {
  const placed = placeComputedDiagram({ source: SOURCE, section: "solution", body: SOURCE.split(/\n\s*Solution\b/i)[1] ?? "" });
  return placed!.scene!;
}
const key = (id: string) => JSON.stringify([id]);

describe("cutting a bearings diagram", () => {
  it("gives every part a clear name, including the north lines, lengths, letters and angles", () => {
    const names = puzzleChoices(bearings()).map(({ name }) => name);
    for (const name of ["Point A", "Letter A", "Line AB", "12 km (on Line AB)", "North line at A", "North line at B",
      "Right angle at B", "Angle at A (045°)", "Angle at B (135°)", "045° (angle at A)", "135° (angle at B)", "N (North line at B)"]) {
      expect(names).toContain(name);
    }
  });

  it("attaches the N label to its north line through the hidden tip point", () => {
    const scene = bearings();
    const label = scene.objects.find((object) => object.id === "north_label_B");
    expect(label?.type === "label" && resolveOwnerId(scene, label.ownerId)).toBe("north_B");
    const puzzle = buildDiagramPuzzle(scene, [key("north_B")]);
    expect(puzzle.pieces[0].visible).toEqual(["north_B", "north_label_B"]);
    expect(puzzle.scaffoldIds).not.toContain("north_label_B");
  });

  it("cuts everything so nothing is left printed on the board", () => {
    const scene = bearings();
    const ids = puzzleChoices(scene).map(({ id }) => id);
    const saved = withPuzzleGroups(scene, ids.map((id) => [id]), 2);
    const puzzle = buildDiagramPuzzle(saved, ids);
    expect(puzzle.scaffoldIds).toEqual([]);
    expect(puzzle.pieces).toHaveLength(ids.length);
    expect(gradeDiagramPuzzle(puzzle.pieces, new Map(puzzle.pieces.map((piece) => [piece.id, { ...piece.origin, angle: 0 }])), false)).toBe(true);
  });
});

describe("the stamp board", () => {
  const lines = [key("seg_AB"), key("seg_BC"), key("seg_AC")];

  it("puts every uncut part in the tray, so the board can start empty", () => {
    const scene = withPuzzleSelection(bearings(), lines);
    const ids = stampPieceIds(scene);
    expect(ids.slice(0, 3)).toEqual(lines);
    for (const id of ["p_A", "p_B", "p_C", "north_A", "north_B", "ang_ABC", "ang_bearing_A", "ang_bearing_B"]) expect(ids).toContain(key(id));
    expect(ids).not.toContain(key("north_label_B"));
    expect(buildDiagramPuzzle(scene, ids).scaffoldIds).toEqual([]);
  });

  it("grades a copy built anywhere, ignoring extra copies and untested parts", () => {
    const scene = withPuzzleSelection(bearings(), lines);
    const graded = buildDiagramPuzzle(scene, lines);
    const shift = { x: 240, y: 90 };
    const instances: StampInstance[] = graded.pieces.map((piece, i) => ({
      iid: `${piece.id}#${i}`, piece: piece.id, x: piece.origin.x + shift.x, y: piece.origin.y + shift.y, angle: 0,
    }));
    instances.push({ iid: "spare-line", piece: lines[0], x: -400, y: 700, angle: 0 });
    instances.push({ iid: "spare-line-2", piece: lines[0], x: 30, y: 30, angle: 0 });
    instances.push({ iid: "north", piece: key("north_A"), x: 10, y: 10, angle: 0 });
    const assigned = assignStampInstances(graded.pieces, instances, false);
    expect(assigned.size).toBe(3);
    expect(gradeDiagramPuzzle(graded.pieces, assigned, false)).toBe(true);
    expect(evaluatePuzzleJoints(graded.pieces, assigned).every((joint) => joint.correct)).toBe(true);
  });

  it("keeps old one-copy attempts working", () => {
    const scene = withPuzzleSelection(bearings(), lines);
    const graded = buildDiagramPuzzle(scene, lines);
    const placements = graded.pieces.map((piece) => [piece.id, { ...piece.origin, angle: 0 }] as [string, { x: number; y: number; angle: number }]);
    const instances = instancesFromPlacements(placements);
    expect(instances.map(({ iid, piece }) => [iid, piece])).toEqual(lines.map((id) => [id, id]));
    expect(gradeDiagramPuzzle(graded.pieces, assignStampInstances(graded.pieces, instances, false), false)).toBe(true);
  });

  it("joins the end of a new copy to the nearest end already on the board", () => {
    const scene = bearings();
    const board = buildDiagramPuzzle(scene, stampPieceIds(withPuzzleSelection(scene, lines)));
    const pieces = new Map(board.pieces.map((piece) => [piece.id, piece]));
    const ab = pieces.get(lines[0])!;
    const bc = pieces.get(lines[1])!;
    const placed: StampInstance[] = [{ iid: "ab", piece: ab.id, x: ab.origin.x + 100, y: ab.origin.y, angle: 0 }];
    const near = { x: bc.origin.x + 106, y: bc.origin.y + 5, angle: 0 };
    const snapped = snapStamp(bc, pieces, placed, undefined, near, 18);
    const b1 = transform(ab.anchors[1], ab.origin, placed[0]);
    const b2 = transform(bc.anchors[0], bc.origin, snapped);
    expect(Math.hypot(b1.x - b2.x, b1.y - b2.y)).toBeLessThan(0.01);
  });
});

describe("clicking parts of the drawing", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    const dom = new JSDOM("<!doctype html><html><body></body></html>");
    for (const name of ["window", "document", "navigator", "HTMLElement", "Node", "MouseEvent"]) vi.stubGlobal(name, (dom.window as any)[name]);
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

  it("offers a click target for every cuttable part, with small parts on top", async () => {
    const scene = bearings();
    const picks: string[] = [];
    await act(async () => root.render(<GeometryDiagram scene={scene} pickParts onPickObject={(id, field) => picks.push(field ? `${id}|${field}` : id)} />));
    const targets = [...host.querySelectorAll<SVGElement>("svg *")].filter((node) => node.getAttribute("style")?.includes("pointer-events: all"));
    for (const target of targets) {
      await act(async () => { target.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true })); });
    }
    const expected = puzzleChoices(scene).map(({ objectId, field }) => field ? `${objectId}|${field}` : objectId);
    for (const part of expected) expect(picks).toContain(part);
    // Later targets are drawn on top: the short north line at B must sit
    // above the bearing wedge at B and the N label box, so it can be clicked.
    expect(picks.indexOf("north_B")).toBeGreaterThan(picks.indexOf("ang_bearing_B"));
    expect(picks.indexOf("north_B")).toBeGreaterThan(picks.indexOf("north_label_B"));
    expect(picks.indexOf("p_B")).toBeGreaterThan(picks.indexOf("north_B"));
  });
});

describe("DiagramStampBoard", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    const dom = new JSDOM("<!doctype html><html><body></body></html>");
    for (const name of ["window", "document", "navigator", "HTMLElement", "Node", "MouseEvent", "DOMPoint"]) vi.stubGlobal(name, (dom.window as any)[name]);
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

  it("starts empty, reuses tray pieces, and keeps the drawing after closing", async () => {
    const { DiagramStampBoard } = await import("@/components/smartboard/DiagramPuzzle");
    const scene = withPuzzleSelection(bearings(), [key("seg_AB"), key("seg_BC"), key("seg_AC")]);
    const snapshots: { instances?: StampInstance[] }[] = [];
    const view = (open: boolean) => <DiagramStampBoard scene={scene} open={open} onEvaluate={(snapshot) => snapshots.push(snapshot)} />;
    await act(async () => root.render(view(false)));
    expect(host.innerHTML).toBe("");
    await act(async () => root.render(view(true)));
    expect(host.querySelectorAll("[data-puzzle-piece]")).toHaveLength(0);
    const add = () => host.querySelector<HTMLButtonElement>('button[aria-label="Add Line AB"]')!;
    expect(add()).toBeTruthy();
    for (let i = 0; i < 3; i++) {
      await act(async () => { add().dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 })); });
    }
    expect(add()).toBeTruthy();
    expect(host.querySelectorAll("[data-puzzle-piece]")).toHaveLength(3);
    expect(snapshots.at(-1)?.instances).toHaveLength(3);
    await act(async () => root.render(view(false)));
    expect(host.querySelector('[aria-label="Puzzle tray"]')).toBeNull();
    expect(host.querySelectorAll("[data-puzzle-piece]")).toHaveLength(3);
  });
});
