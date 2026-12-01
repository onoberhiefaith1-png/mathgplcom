import { describe, expect, it } from "vitest";
import type { BlockRow, SectionRow } from "@/hooks/useNotebook";
import { attrsWithGrid } from "@/lib/floating/structureGrid";
import { assignNoteObjects, isFloatableObject, readSolutionObjects } from "@/lib/floating/solutionItems";
import { defaultRetainedCells, generateTableLines, gridFromObject } from "@/lib/floating/tableGrid";
import { MATH_BUILDERS } from "@/lib/lessonnotes/assets/mathBuilders";
import { aiTextToNodes } from "@/lib/lessonnotes/aiToNodes";
import { splitDirectives } from "@/lib/lessonnotes/ai/materializeDirectives";
import { buildWorkspaceManifest } from "@/lib/lessonnotes/ai/toolManifest";
import { buildReservoirs } from "@/lib/smartboard/presentation";

const mathBuilderExamples = () => [...buildWorkspaceManifest().matchAll(/\[\[tool:mathBuilder [^\]]+\]\]/g)]
  .map(([example]) => example);

function objectFromExample(directive: string, objId = "builder") {
  const [paragraph] = aiTextToNodes(directive);
  const node = paragraph?.content?.[0];
  if (node?.type !== "mathVisual") throw new Error("The AI example did not become a visual node");
  const [object] = readSolutionObjects({
    objects: [{ objId, nodeType: node.type, attrs: node.attrs, afterLine: 1, inSolution: true }],
  });
  return object;
}

const sectionWithBuilder = (object: ReturnType<typeof objectFromExample>, highlighted = false): SectionRow => ({
  id: "section",
  notebook_id: "notebook",
  order_index: 0,
  title: null,
  kind: "example",
  loose: [],
  subsections: [{
    id: "subsection",
    section_id: "section",
    order_index: 0,
    floating_bucket: null,
    floating_lines: null,
    floating_highlights: highlighted ? [{ uid: "highlight", groupId: 1, payload: "[Builder]", object }] : null,
    blocks: [
      { id: "problem", section_id: "section", subsection_id: "subsection", order_index: 0, kind: "problem", content_ascii: "Convert 25 to base 2." },
      { id: "solution", section_id: "section", subsection_id: "subsection", order_index: 1, kind: "solution", content_ascii: "Use repeated division.", content_json: { objects: [object] } as BlockRow["content_json"] },
    ],
  }],
});

describe("Math Builders", () => {
  it("materializes every advertised AI example into the same editable family as manual insertion", () => {
    const generated = mathBuilderExamples().map((example) => objectFromExample(example));
    expect(generated).toHaveLength(MATH_BUILDERS.length);
    for (const builder of MATH_BUILDERS) {
      const visual = builder.render;
      if (visual.kind !== "visual") throw new Error("Expected a visual builder");
      const object = generated.find((item) => item.attrs.attrs.mathBuilder === visual.attrs?.mathBuilder);
      expect(object?.attrs.family).toBe(visual.visual);
      expect(object && isFloatableObject(object)).toBe(true);
      const grid = object && gridFromObject(object);
      expect(grid?.structureId).toBeTruthy();
      expect(grid && generateTableLines(grid, "row").length).toBeGreaterThan(0);
      expect(grid && generateTableLines(grid, "column").length).toBeGreaterThan(0);
    }
  });

  it("keeps the conversion givens removable and every subsequent base in its own cell", () => {
    const object = objectFromExample('[[tool:mathBuilder kind="baseConversion" decimal="25" base="2"]]');
    const grid = gridFromObject(object)!;
    expect(grid.cells).toEqual([
      ["2", "25", "1"], ["2", "12", "0"], ["2", "6", "0"], ["2", "3", "1"], ["2", "1", "1"],
    ]);
    expect(defaultRetainedCells(grid)).toEqual(["0:0", "0:1"]);
    expect(generateTableLines(grid, "column")[0].cellKeys).toContain("1:0");
    const board = attrsWithGrid(grid.structureId!, { ...grid.structureAttrs, attrs: object.attrs.attrs }, [
      ["2", "25", ""], ["", "", ""],
    ]);
    expect(board.attrs).toBeUndefined();
    expect(board.rows).toEqual([{ b: "2", q: "25", r: "" }, { b: "", q: "", r: "" }]);
    const roundTrip = gridFromObject({ ...object, attrs: board });
    expect(roundTrip?.cells[1]).toEqual(["", "", ""]);
  });

  it("delivers an unhighlighted builder as a completed note and withholds the selected builder's solution", () => {
    const object = objectFromExample('[[tool:mathBuilder kind="baseConversion" decimal="25" base="2"]]');
    expect(assignNoteObjects([], [object]).leading).toEqual([object]);
    const [note] = buildReservoirs([sectionWithBuilder(object)]);
    expect(note.fragments).toEqual([]);
    expect(note.lines.flatMap((line) => line.noteObjects ?? [])).toMatchObject([{ objId: object.objId, attrs: object.attrs }]);
    const [highlighted] = buildReservoirs([sectionWithBuilder(object, true)]);
    expect(highlighted.lines.flatMap((line) => line.noteObjects ?? [])).toEqual([]);
    expect(highlighted.fragments).toEqual([]);
  });

  it("aligns generated long division working and preserves a zero quotient digit", () => {
    const object = objectFromExample('[[tool:mathBuilder kind="longDivision" divisor="24" dividend="936"]]');
    expect(object.attrs.attrs.workingRows).toEqual([
      ["7", "2", ""], ["2", "1", "6"], ["2", "1", "6"], ["", "", "0"],
    ]);
    const zero = objectFromExample('[[tool:mathBuilder kind="longDivision" divisor="5" dividend="1005"]]');
    expect(zero.attrs.attrs.quotientDigits).toEqual(["", "2", "0", "1"]);
  });

  it("adds a builder left as notes after an already-authored work line", () => {
    const object = objectFromExample('[[tool:mathBuilder kind="baseConversion" decimal="25" base="2"]]');
    object.afterLine = 2;
    const section = sectionWithBuilder(object);
    const sub = section.subsections[0];
    sub.floating_highlights = [{ uid: "step", groupId: 1, payload: "25 ÷ 2", tokens: [{ line: 0, tok: 0 }] }];
    const [board] = buildReservoirs([section]);
    expect(board.lines).toHaveLength(1);
    expect(board.lines[0].equation).toBe("25 ÷ 2");
    expect(board.lines[0].noteObjects?.map((item) => item.objId)).toEqual([object.objId]);
  });

  it("rejects invalid parameter sets without inserting broken builders", () => {
    for (const directive of [
      '[[tool:mathBuilder kind="baseConversion" decimal="25" base="1"]]',
      '[[tool:mathBuilder kind="barChart" labels="A|B" values="3|12" axisMax="10"]]',
      '[[tool:mathBuilder kind="venn" sets="A|B" counts="1|2|3"]]',
      '[[tool:mathBuilder kind="lcmLadder" divisors="2" rows="2|3;1|1"]]',
    ]) {
      expect(splitDirectives(directive).every((entry) => entry.kind === "text")).toBe(true);
    }
  });
});
