import { describe, expect, it } from "vitest";
import {
  applyPuzzleToDocument, applyPuzzleToObjects, refreshDiagramCopy, refreshHighlightDiagrams, winningPuzzle,
} from "@/lib/floating/diagramSource";
import type { SolutionObject } from "@/lib/floating/solutionItems";
import { withPuzzleSelection } from "@/lib/geometry/diagramPuzzle";
import { readPuzzleScene } from "@/lib/graph/graphPuzzle";
import { buildReservoirs } from "@/lib/smartboard/presentation";
import type { BlockRow, SectionRow } from "@/hooks/useNotebook";
import type { GeometryScene } from "@/lib/geometry/scene";

// Bearings diagram: the first draft put the letter B on the right of the north
// line and the 045° value across the north line at A. The teacher moved both.
const bearings = (bLabel: { dx: number; dy: number }, value: { dx: number; dy: number }): GeometryScene => ({
  bounds: { width: 360, height: 240 },
  objects: [
    { id: "p_A", type: "point", x: 36, y: 212, label: "A" },
    { id: "p_B", type: "point", x: 200, y: 48, label: "B", labelOffset: bLabel },
    { id: "p_C", type: "point", x: 324, y: 171, label: "C" },
    { id: "p_N1", type: "point", x: 36, y: 140, label: "N1", hidden: true },
    { id: "seg_AB", type: "segment", a: "p_A", b: "p_B", distance: "12 km" },
    { id: "seg_BC", type: "segment", a: "p_B", b: "p_C", distance: "9 km" },
    { id: "north_A", type: "segment", a: "p_A", b: "p_N1", arrow: "end" },
    { id: "ang_A", type: "angle", vertex: "p_A", a: "p_N1", b: "p_B", value: "045°", valueOffset: value },
  ],
});
const ORIGINAL = bearings({ dx: 8, dy: -6 }, { dx: -2, dy: 0 });
const EDITED = bearings({ dx: -18, dy: -6 }, { dx: 14, dy: -10 });

const diagram = (scene: GeometryScene, extra: Record<string, unknown> = {}): SolutionObject => ({
  objId: "geometryDiagram#dg-1", nodeType: "geometryDiagram", family: "diagram", label: "Diagram",
  afterLine: 0, floatable: false, diagramId: "dg-1", attrs: { diagramId: "dg-1", scene, ...extra },
});
const offsets = (object: SolutionObject) => {
  const scene = object.attrs.scene as GeometryScene;
  const b = scene.objects.find((item) => item.id === "p_B");
  const angle = scene.objects.find((item) => item.id === "ang_A");
  return { b: b?.type === "point" ? b.labelOffset : null, value: angle?.type === "angle" ? angle.valueOffset : null };
};
const pieces = (object: SolutionObject) =>
  ((object.attrs.scene as GeometryScene).meta?.diagramPuzzle as { pieces?: string[] } | undefined)?.pieces;

describe("Bug 1: the generating page draws the edited diagram", () => {
  it("replaces a stale highlighted copy with the lesson note's edited drawing", () => {
    const copy = diagram(ORIGINAL, { diagramActivity: true });
    const fresh = refreshDiagramCopy(copy, [diagram(EDITED)]);
    expect(offsets(fresh)).toEqual({ b: { dx: -18, dy: -6 }, value: { dx: 14, dy: -10 } });
    expect(fresh.attrs.diagramActivity).toBe(true);
    expect(fresh.objId).toBe(copy.objId);
  });

  it("refreshes stored highlights, including note diagrams, and leaves other rows alone", () => {
    const text = { uid: "t", groupId: 1, payload: "045° + 180°" };
    type Row = { uid: string; groupId: number; payload: string; object?: SolutionObject; noteObjects?: SolutionObject[] };
    const stored: Row[] = [text, { uid: "d", groupId: 2, payload: "[Diagram]", object: diagram(ORIGINAL, { diagramActivity: true }) },
      { uid: "n", groupId: 3, payload: "225°", noteObjects: [diagram(ORIGINAL)] }];
    const [first, second, third] = refreshHighlightDiagrams(stored, [diagram(EDITED)]);
    expect(first).toBe(text);
    expect(offsets(second.object!)).toEqual(offsets(diagram(EDITED)));
    expect(offsets(third.noteObjects![0])).toEqual(offsets(diagram(EDITED)));
  });

  it("keeps the copy when the diagram is no longer in the lesson note", () => {
    const copy = diagram(ORIGINAL, { diagramActivity: true });
    expect(refreshDiagramCopy(copy, [])).toBe(copy);
  });

  it("draws the Smartboard diagram from the lesson note, not the stale highlight", () => {
    const section: SectionRow = {
      id: "sec-1", notebook_id: "nb-1", kind: "example", title: null, order_index: 0, loose: [],
      subsections: [{
        id: "sub-1", section_id: "sec-1", order_index: 0,
        blocks: [
          { id: "p", section_id: "sec-1", subsection_id: "sub-1", kind: "problem", content_ascii: "A ship", order_index: 0 },
          { id: "s", section_id: "sec-1", subsection_id: "sub-1", kind: "solution", content_ascii: "AC = 15 km", order_index: 1,
            content_json: { objects: [diagram(EDITED)] } as BlockRow["content_json"] },
        ],
        floating_lines: null, floating_bucket: null,
        floating_highlights: [{ uid: "d", groupId: 1, payload: "[Diagram]", object: diagram(ORIGINAL, { diagramActivity: true }) }],
      }],
    } as SectionRow;
    const [reservoir] = buildReservoirs([section]);
    const shown = reservoir.lines.flatMap((line) => line.noteObjects ?? []).find((object) => object.attrs.diagramActivity);
    expect(shown && offsets(shown)).toEqual(offsets(diagram(EDITED)));
  });
});

describe("Bug 2: one puzzle, stored with the diagram, editable from both places", () => {
  const cutInProperties = withPuzzleSelection(EDITED, [JSON.stringify(["seg_AB"]), JSON.stringify(["seg_BC"])]);

  it("brings a puzzle cut in Geometry properties to the generating page", () => {
    const copy = diagram(ORIGINAL, { diagramActivity: true });
    expect(pieces(refreshDiagramCopy(copy, [diagram(cutInProperties)]))).toHaveLength(2);
  });

  it("keeps a newer puzzle cut on the generating page, and a newer one from the note wins back", () => {
    const later = { ...cutInProperties, meta: { diagramPuzzle: { pieces: [JSON.stringify(["north_A"])], updatedAt: Number.MAX_SAFE_INTEGER } } };
    const copy = diagram(later, { diagramActivity: true });
    const kept = refreshDiagramCopy(copy, [diagram(cutInProperties)]);
    expect(pieces(kept)).toEqual([JSON.stringify(["north_A"])]);
    expect(offsets(kept)).toEqual(offsets(diagram(EDITED)));
    const older = diagram({ ...ORIGINAL, meta: { diagramPuzzle: { pieces: ["x"], updatedAt: 1 } } }, { diagramActivity: true });
    expect(pieces(refreshDiagramCopy(older, [diagram(cutInProperties)]))).toHaveLength(2);
  });

  it("migrates an old puzzle saved only on the generating page", () => {
    const legacy = diagram({ ...ORIGINAL, meta: { diagramPuzzle: { pieces: [JSON.stringify(["seg_AB"])] } } }, { diagramActivity: true });
    const fresh = refreshDiagramCopy(legacy, [diagram(EDITED)]);
    expect(pieces(fresh)).toEqual([JSON.stringify(["seg_AB"])]);
    expect(offsets(fresh)).toEqual(offsets(diagram(EDITED)));
  });

  it("lets a later removal in the note win over an old copy", () => {
    const removed = withPuzzleSelection(EDITED, []);
    const legacy = diagram({ ...ORIGINAL, meta: { diagramPuzzle: { pieces: ["old"] } } }, { diagramActivity: true });
    expect(pieces(refreshDiagramCopy(legacy, [diagram(removed)]))).toEqual([]);
    expect(winningPuzzle(diagram(removed).attrs, legacy.attrs)).toMatchObject({ pieces: [] });
  });

  it("stores a puzzle saved on the generating page on the lesson note's block and document", () => {
    const puzzle = cutInProperties.meta!.diagramPuzzle as Record<string, unknown>;
    const block = { objects: [diagram(EDITED), { ...diagram(EDITED), objId: "geometryDiagram#other", diagramId: "other", attrs: { diagramId: "other", scene: EDITED } }] };
    const { json, changed } = applyPuzzleToObjects(block, diagram(ORIGINAL), puzzle);
    expect(changed).toBe(true);
    const objects = (json as typeof block).objects;
    expect(pieces(objects[0])).toHaveLength(2);
    expect(offsets(objects[0])).toEqual(offsets(diagram(EDITED)));
    expect(pieces(objects[1])).toBeUndefined();

    const doc = { type: "doc", content: [{ type: "paragraph" }, { type: "geometryDiagram", attrs: { diagramId: "dg-1", scene: EDITED } }] };
    const result = applyPuzzleToDocument(doc, "dg-1", puzzle);
    expect(result.changed).toBe(true);
    const node = (result.doc as typeof doc).content[1] as { attrs: { scene: GeometryScene } };
    expect((node.attrs.scene.meta?.diagramPuzzle as { pieces: string[] }).pieces).toHaveLength(2);
    expect(node.attrs.scene.objects).toBe(EDITED.objects);
    expect(applyPuzzleToDocument(doc, "missing", puzzle).changed).toBe(false);
  });

  it("keeps a Smart Graph puzzle readable when the graph node has no scene of its own", () => {
    const graphAttrs = { diagramId: "g-1", shapes: [{ id: "l", kind: "line", pts: [{ x: 0, y: 0 }, { x: 2, y: 2 }] }] };
    const built = readPuzzleScene("smartGraph", graphAttrs)!;
    const cut = withPuzzleSelection(built, [JSON.stringify(["graph-shape:l"])]);
    const copy: SolutionObject = { objId: "smartGraph#g-1", nodeType: "smartGraph", family: "diagram", label: "Graph",
      afterLine: 0, diagramId: "g-1", attrs: { ...graphAttrs, diagramActivity: true, scene: cut } };
    const source: SolutionObject = { ...copy, attrs: graphAttrs };
    const fresh = refreshDiagramCopy(copy, [source]);
    expect(readPuzzleScene("smartGraph", fresh.attrs)?.meta?.diagramPuzzle).toMatchObject({ pieces: [JSON.stringify(["graph-shape:l"])] });
  });
});
