import { describe, expect, it } from "vitest";
import type { BlockRow, SectionRow } from "@/hooks/useNotebook";
import { attrsWithGrid } from "@/lib/floating/structureGrid";
import { assignNoteObjects, isFloatableObject, readSolutionObjects } from "@/lib/floating/solutionItems";
import { defaultRetainedCells, detectTableOrientation, generateTableLines, gridFromObject, holdNumberBaseAdditionTokens, isMathBuilderActivity, type TableGrid } from "@/lib/floating/tableGrid";
import { structureGridFromObject } from "@/lib/floating/structureGrid";
import { MATH_BUILDERS } from "@/lib/lessonnotes/assets/mathBuilders";
import { aiTextToNodes } from "@/lib/lessonnotes/aiToNodes";
import { splitDirectives } from "@/lib/lessonnotes/ai/materializeDirectives";
import { buildWorkspaceManifest } from "@/lib/lessonnotes/ai/toolManifest";
import { isCellCorrect, type TableGroup } from "@/lib/smartboard/tableActivity";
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
    const columnLines = generateTableLines(grid, "column");
    expect(columnLines.every((line) => line.cellKeys.every((key) => !key.endsWith(":0")))).toBe(true);
    expect(columnLines[0].values).toEqual(["25", "12", "6", "3", "1"]);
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
    const grid = gridFromObject(object)!;
    expect(defaultRetainedCells(grid)).toEqual([]);
    expect(generateTableLines(grid, "row")[1].values).toEqual(["24", "9", "3", "6"]);
    expect(generateTableLines(grid, "column")[0].values).toEqual(["24"]);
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

  it("keeps carries, borrowed digits, and decimal places aligned and treats unused positions as structure", () => {
    const addition = gridFromObject(objectFromExample('[[tool:mathBuilder kind="verticalAddition" first="687" second="458"]]'))!;
    expect(addition.cells).toEqual([["1", "1", "1", ""], ["", "6", "8", "7"], ["", "4", "5", "8"], ["1", "1", "4", "5"]]);
    expect(defaultRetainedCells(addition)).toEqual(["1:1", "1:2", "1:3", "2:1", "2:2", "2:3"]);
    expect(addition.staticCells).toContain("0:3");

    const subtraction = gridFromObject(objectFromExample('[[tool:mathBuilder kind="verticalSubtraction" first="1000" second="1"]]'))!;
    expect(subtraction.cells[0]).toEqual(["0", "9", "9", "10"]);
    expect(subtraction.cells.at(-1)).toEqual(["", "9", "9", "9"]);
    const decimal = gridFromObject(objectFromExample('[[tool:mathBuilder kind="decimalArithmetic" operation="subtract" first="12.6" second="3.45"]]'))!;
    expect(decimal.structureAttrs?.fractionDigits).toBe(2);
    expect(decimal.cells.at(-1)).toEqual(["", "9", "1", "5"]);
  });

  it("uses the same vertical builder in different bases and grades entries in the selected base", () => {
    const input = '[[tool:mathBuilder kind="verticalAddition" first="1011" second="110" base="2"]]';
    const grid = gridFromObject(objectFromExample(input))!;
    expect(grid.structureAttrs?.radix).toBe(2);
    expect(grid.cells.at(-1)).toEqual(["1", "0", "0", "0", "1"]);
    expect(isCellCorrect({ grid } as TableGroup, { "3:0": "001" }, "3:0")).toBe(true);
    expect(isCellCorrect({ grid } as TableGroup, { "3:0": "2-1" }, "3:0")).toBe(false);

    const subtract = gridFromObject(objectFromExample('[[tool:mathBuilder kind="verticalSubtraction" first="100" second="2" base="3"]]'))!;
    expect(subtract.cells.at(-1)).toEqual(["", "2", "1"]);
    const multiply = gridFromObject(objectFromExample('[[tool:mathBuilder kind="verticalMultiplication" first="11" second="10" base="2"]]'))!;
    expect(multiply.cells.at(-1)).toEqual(["1", "1", "0"]);
  });

  it("marks the chosen base and preserves multiplication offsets, including zero rows", () => {
    const multiplication = gridFromObject(objectFromExample('[[tool:mathBuilder kind="verticalMultiplication" first="36" second="204"]]'))!;
    expect(multiplication.cells.slice(2)).toEqual([
      ["", "1", "4", "4"], ["", "", "0", ""], ["7", "2", "", ""], ["7", "3", "4", "4"],
    ]);
    const binary = gridFromObject(objectFromExample('[[tool:mathBuilder kind="baseSubtraction" first="1000" second="11" base="2"]]'))!;
    expect(binary.cells[0]).toEqual(["0", "1", "1", "10"]);
    const group = { grid: binary } as TableGroup;
    expect(isCellCorrect(group, { "0:3": "010" }, "0:3")).toBe(true);
    expect(isCellCorrect(group, { "0:3": "5+5" }, "0:3")).toBe(false);
    expect(splitDirectives('[[tool:mathBuilder kind="baseAddition" first="102" second="1" base="2"]]').every((entry) => entry.kind === "text")).toBe(true);
  });

  it("keeps branch probabilities in sibling pairs and checks valid pie angles", () => {
    const tree = gridFromObject(objectFromExample('[[tool:mathBuilder kind="probabilityTree" labels="H|T|H|T|H|T" probabilities="1/3|2/3|1/4|3/4|1|0"]]'))!;
    expect(tree.cells).toEqual([["1/3", "2/3"], ["1/4", "3/4"], ["1", "0"]]);
    expect(isCellCorrect({ grid: tree } as TableGroup, { "0:0": "2/6" }, "0:0")).toBe(true);
    const pie = gridFromObject(objectFromExample('[[tool:mathBuilder kind="pieChart" labels="A|B|C" angles="180|97.5|82.5"]]'))!;
    expect(pie.cells).toEqual([["180"], ["97.5"], ["82.5"]]);
    const bad = [
      '[[tool:mathBuilder kind="pieChart" labels="A|B" angles="90|180"]]',
      '[[tool:mathBuilder kind="probabilityTree" labels="H|T|H|T|H|T" probabilities="1/3|1/3|1|0|1|0"]]',
    ];
    for (const directive of bad) expect(splitDirectives(directive).every((entry) => entry.kind === "text")).toBe(true);
  });

  it("builds short division carries and base division working with their distinct layouts", () => {
    const short = gridFromObject(objectFromExample('[[tool:mathBuilder kind="shortDivision" dividend="647" divisor="6"]]'))!;
    expect(short.cells).toEqual([["", "1", "0", "7"], ["", "", "", "4"], ["6", "6", "4", "7"], ["", "", "", "5"]]);
    expect(defaultRetainedCells(short)).toEqual(["2:0", "2:1", "2:2", "2:3"]);
    const binary = gridFromObject(objectFromExample('[[tool:mathBuilder kind="baseDivision" dividend="1100" divisor="11" base="2"]]'))!;
    expect(binary.cells[0]).toEqual(["", "", "1", "0", "0"]);
    expect(binary.cells.at(-1)).toEqual(["", "", "", "", "0"]);
    expect(isCellCorrect({ grid: binary } as TableGroup, { "0:2": "01" }, "0:2")).toBe(true);
    expect(isCellCorrect({ grid: binary } as TableGroup, { "0:2": "2-1" }, "0:2")).toBe(false);
    const hex = gridFromObject(objectFromExample('[[tool:mathBuilder kind="baseDivision" dividend="FF" divisor="A" base="16"]]'))!;
    expect(hex.cells[0]).toEqual(["", "1", "9"]);
    expect(hex.cells.at(-1)).toEqual(["", "", "5"]);
  });

  it("builds synthetic division with missing coefficients and keeps square root pairs aligned", () => {
    const synthetic = gridFromObject(objectFromExample('[[tool:mathBuilder kind="syntheticDivision" root="2" coefficients="1|0|−5|6"]]'))!;
    expect(synthetic.cells).toEqual([["2", "1", "0", "-5", "6"], ["", "", "2", "4", "-2"], ["", "1", "2", "-1", "4"]]);
    const square = gridFromObject(objectFromExample('[[tool:mathBuilder kind="squareRootWorking" radicand="144"]]'))!;
    expect(square.cells).toEqual([["", "1", "2"], ["", "1", "44"], ["", "1", ""], ["", "", "44"], ["", "", "22"], ["", "", "44"], ["", "", "0"]]);
    const nonsquare = gridFromObject(objectFromExample('[[tool:mathBuilder kind="squareRootWorking" radicand="320"]]'))!;
    expect(nonsquare.cells[0]).toEqual(["", "1", "7"]);
    expect(nonsquare.cells.at(-1)).toEqual(["", "", "31"]);
  });

  it("builds polynomial long division with powers aligned and rejects fractional quotient steps", () => {
    const input = '[[tool:mathBuilder kind="polynomialLongDivision" dividend="1|3|2" divisor="1|1"]]';
    const grid = gridFromObject(objectFromExample(input))!;
    expect(grid.cells).toEqual([
      ["", "", "1", "2"], ["x + 1", "1", "3", "2"], ["", "1", "1", ""],
      ["", "", "2", "2"], ["", "", "2", "2"], ["", "", "", "0"],
    ]);
    expect(defaultRetainedCells(grid)).toEqual(["1:0", "1:1", "1:2", "1:3"]);
    const withRemainder = gridFromObject(objectFromExample('[[tool:mathBuilder kind="polynomialLongDivision" dividend="1|0|1" divisor="1|-1"]]'))!;
    expect(withRemainder.cells.at(-1)).toEqual(["", "", "", "2"]);
    const fractional = '[[tool:mathBuilder kind="polynomialLongDivision" dividend="1|0|1" divisor="2|1"]]';
    expect(splitDirectives(fractional).every((entry) => entry.kind === "text")).toBe(true);
  });

  it("captures typed polynomial terms in rows and columns, including powers and signed s terms", () => {
    const input = '[[tool:mathBuilder kind="polynomialLongDivision" dividend="2s^3-3s^2+4s-7" divisor="s-2"]]';
    const grid = gridFromObject(objectFromExample(input))!;
    expect(defaultRetainedCells(grid)).toEqual([]);
    expect(generateTableLines(grid, "row").map((line) => line.values)).toEqual([
      ["2s^{2}", "+s", "+6"], ["s", "-2", "2s^{3}", "-3s^{2}", "+4s", "-7"],
      ["2s^{3}", "-4s^{2}"], ["s^{2}", "+4s", "-7"], ["s^{2}", "-2s"],
      ["6s", "-7"], ["6s", "-12"], ["5"],
    ]);
    expect(generateTableLines(grid, "column").find((line) => line.cellKeys.includes("5:4"))?.values)
      .toEqual(["+6", "+4s", "+4s", "-2s", "6s", "6s"]);
    const fraction = gridFromObject(objectFromExample('[[tool:mathBuilder kind="polynomialLongDivision" dividend="x^2+1" divisor="2x+1"]]'))!;
    expect(fraction.cells[0].filter(Boolean)).toEqual(["\\frac{1}{2}x", "-\\frac{1}{4}"]);
    expect(fraction.cells.at(-1)?.at(-1)).toBe("\\frac{5}{4}");
  });

  it("retains the factor-tree root and grades mapping destinations as labels", () => {
    const factor = gridFromObject(objectFromExample('[[tool:mathBuilder kind="factorTree" number="84"]]'))!;
    expect(factor.cells.flat()).toEqual(["84", "7", "12", "3", "4", "2", "2"]);
    expect(factor.structureAttrs?.parents).toEqual([-1, 0, 0, 2, 2, 4, 4]);
    expect(defaultRetainedCells(factor)).toEqual(["0:0"]);
    const mapping = gridFromObject(objectFromExample('[[tool:mathBuilder kind="mappingDiagram" domain="A|B" range="2|3" outputs="2|2"]]'))!;
    expect(mapping.cells).toEqual([["2"], ["2"]]);
    expect(isCellCorrect({ grid: mapping } as TableGroup, { "0:0": "2" }, "0:0")).toBe(true);
    expect(isCellCorrect({ grid: mapping } as TableGroup, { "0:0": "1+1" }, "0:0")).toBe(false);
    const invalid = '[[tool:mathBuilder kind="mappingDiagram" domain="A|B" range="1|2" outputs="1|3"]]';
    expect(splitDirectives(invalid).every((entry) => entry.kind === "text")).toBe(true);
  });

  it("grades unlabelled plot coordinates as an unordered set, consuming each expected point once", () => {
    const plot = gridFromObject(objectFromExample('[[tool:mathBuilder kind="scatterPlot" points="1,2;3,4;5,6"]]'))!;
    const group = { grid: plot, retained: ["0:0"] } as TableGroup;
    const reversed = { "1:0": "(5.0, 6)", "2:0": "3,4" };
    expect(isCellCorrect(group, reversed, "1:0")).toBe(true);
    expect(isCellCorrect(group, reversed, "2:0")).toBe(true);
    const duplicate = { "1:0": "(5,6)", "2:0": "(5,6)" };
    expect(isCellCorrect(group, duplicate, "1:0")).toBe(true);
    expect(isCellCorrect(group, duplicate, "2:0")).toBe(false);
    expect(isCellCorrect(group, { "1:0": "(1,2)" }, "1:0")).toBe(false);
  });

  it("keeps stacked segments in separate cells and validates graph construction rules", () => {
    const stack = gridFromObject(objectFromExample('[[tool:mathBuilder kind="stackedBarChart" categories="A|B" series="Year 1|Year 2" heights="4|7;3|6"]]'))!;
    expect(stack.headers).toEqual(["Year 1", "Year 2"]);
    expect(stack.cells).toEqual([["4","7"],["3","6"]]);
    expect(stack.structureAttrs?.axisMax).toBeGreaterThanOrEqual(11);
    for (const source of [
      '[[tool:mathBuilder kind="ogive" points="0,0;1,9;2,4"]]',
      '[[tool:mathBuilder kind="frequencyPolygon" points="3,2;2,1"]]',
      '[[tool:mathBuilder kind="stackedBarChart" categories="A" series="S|T" heights="7|8" axisMax="10"]]',
    ]) expect(splitDirectives(source).every(entry => entry.kind === "text")).toBe(true);
  });

  it("keeps class boundaries and frequencies while grading histogram densities", () => {
    const histogram = gridFromObject(objectFromExample('[[tool:mathBuilder kind="histogram" boundaries="0|5|15" frequencies="10|30"]]'))!;
    expect(histogram.cells).toEqual([["2"], ["3"]]);
    const board = attrsWithGrid("builderstats", histogram.structureAttrs!, [[""], ["3"]]);
    expect(board.boundaries).toEqual([0, 5, 15]);
    expect(board.frequencies).toEqual([10, 30]);
    expect(board.values).toEqual(["", "3"]);
    expect(isCellCorrect({ grid: histogram } as TableGroup, { "1:0": "30/10" }, "1:0")).toBe(true);
  });

  it("distinguishes open and closed intervals and checks sorted leaves with duplicates", () => {
    const line = gridFromObject(objectFromExample('[[tool:mathBuilder kind="numberLine" interval="[2|5)" axisRange="0,10"]]'))!;
    const interval = { grid: line } as TableGroup;
    expect(isCellCorrect(interval, { "0:0": "[2.0" }, "0:0")).toBe(true);
    expect(isCellCorrect(interval, { "0:0": "(2" }, "0:0")).toBe(false);
    expect(isCellCorrect(interval, { "1:0": "(5" }, "1:0")).toBe(false);
    const stem = gridFromObject(objectFromExample('[[tool:mathBuilder kind="stemLeaf" stems="1|2" leaves="2 4 4|0 1"]]'))!;
    expect(isCellCorrect({ grid: stem } as TableGroup, { "0:0": "2,4,4" }, "0:0")).toBe(true);
    expect(isCellCorrect({ grid: stem } as TableGroup, { "0:0": "24" }, "0:0")).toBe(false);
  });

  it("grades a best-fit line by its predictions and accepts reversed endpoint order", () => {
    const fit = gridFromObject(objectFromExample('[[tool:mathBuilder kind="bestFitLine" points="1,2;2,4;3,7;4,8" tolerance="0.5"]]'))!;
    const group: TableGroup = {
      grid: fit, objId: fit.objId, label: fit.label, orientation: "row", retained: [],
      memberLineIdxs: [0, 1], subcellLineIdxs: {}, tableIndex: 1, branchPrefix: "T",
    };
    expect(fit.structureAttrs?.observations).toHaveLength(4);
    expect(isCellCorrect(group, { "0:0": "(4, 8)", "1:0": "(1, 2)" }, "0:0")).toBe(true);
    expect(isCellCorrect(group, { "0:0": "(1, 2)" }, "0:0")).toBe(false);
    expect(isCellCorrect(group, { "0:0": "(1, 2)", "1:0": "(4, 4)" }, "0:0")).toBe(false);
  });

  it("keeps teacher-defined branch operations and grades classification membership independently of order", () => {
    const branch = gridFromObject(objectFromExample('[[tool:mathBuilder kind="mathBranching" start="4" branches="1:+3|1:×2|2:−1"]]'))!;
    expect(branch.cells.flat()).toEqual(["4", "7", "8", "6"]);
    expect(defaultRetainedCells(branch)).toEqual(["0:0"]);
    const board = attrsWithGrid("builderfactortree", branch.structureAttrs!, [["4"], [""], [""], [""]]);
    expect(board.edges).toEqual(["", "+ 3", "× 2", "− 1"]);
    const groups = gridFromObject(objectFromExample('[[tool:mathBuilder kind="classification" groups="Even|Prime" items="2|6|7" placements="Even + Prime|Even|Prime"]]'))!;
    expect(isCellCorrect({ grid: groups } as TableGroup, { "0:0": "Prime + Even" }, "0:0")).toBe(true);
    expect(isCellCorrect({ grid: groups } as TableGroup, { "0:0": "Prime" }, "0:0")).toBe(false);
  });

  it("rejects invalid parameter sets without inserting broken builders", () => {
    for (const directive of [
      '[[tool:mathBuilder kind="baseDivision" dividend="110" divisor="0" base="2"]]',
      '[[tool:mathBuilder kind="shortDivision" dividend="648" divisor="12"]]',
      '[[tool:mathBuilder kind="baseConversion" decimal="25" base="1"]]',
      '[[tool:mathBuilder kind="barChart" labels="A|B" values="3|12" axisMax="10"]]',
      '[[tool:mathBuilder kind="venn" sets="A|B" counts="1|2|3"]]',
      '[[tool:mathBuilder kind="lcmLadder" divisors="2" rows="2|3;1|1"]]',
    ]) {
      expect(splitDirectives(directive).every((entry) => entry.kind === "text")).toBe(true);
    }
  });
});

describe("NB-22 number-base addition — capture, orientation, empty board", () => {
  const input = '[[tool:mathBuilder kind="baseAddition" first="1011" second="110" base="2"]]';
  const grid = () => gridFromObject(objectFromExample(input))!;

  it("auto-detects a row orientation and does not require the manual toggle", () => {
    expect(detectTableOrientation(grid())).toBe("row");
  });

  it("captures only student digits — never place-value headings, the base, or operators", () => {
    const g = grid();
    const lines = generateTableLines(g, detectTableOrientation(g));
    expect(lines.map((l) => l.label)).toEqual(["Carry", "First number", "Second number", "Result"]);
    expect(lines.some((l) => /^Row\s\d/.test(l.label))).toBe(false);
    const values = lines.flatMap((l) => l.values);
    expect(values).toContain("1");
    expect(values).not.toEqual(expect.arrayContaining(["16s", "8s", "4s", "2s", "1s", "16", "8", "4", "2", "+", "₂", "2"]));
    // The radix itself is not a captured cell (only digits of the working).
    expect(values.every((v) => /^[01]$/.test(v))).toBe(true);
    expect(g.headers.every((h) => !String(h).trim())).toBe(true);
  });


  it("groups every working digit as a floating number — rows and columns, empties omitted", () => {
    const g = grid();
    expect(generateTableLines(g, "row").map((line) => line.values)).toEqual([
      ["1", "1", "1"],
      ["1", "0", "1", "1"],
      ["1", "1", "0"],
      ["1", "0", "0", "0", "1"],
    ]);
    expect(generateTableLines(g, "column").map((line) => line.values)).toEqual([
      ["1", "1"],
      ["1", "1", "0"],
      ["1", "0", "1", "0"],
      ["1", "1", "0"],
      ["1", "0", "1"],
    ]);
    expect(holdNumberBaseAdditionTokens(g.structureAttrs, null)).toBe(true);
    expect(holdNumberBaseAdditionTokens(g.structureAttrs, "0:0")).toBe(false);
    expect(holdNumberBaseAdditionTokens({ mathBuilder: "verticalAddition" }, null)).toBe(false);
  });

  it("starts the smartboard empty — no given digits are retained, and unused cells stay fillable", () => {
    const g = grid();
    expect(defaultRetainedCells(g)).toEqual([]);
    expect(g.staticCells).toEqual([]);
    expect(g.cells[1]).toEqual(["", "1", "0", "1", "1"]);
  });

  it("leaves base-10 vertical addition's retained given digits unchanged", () => {
    const addition = gridFromObject(objectFromExample('[[tool:mathBuilder kind="verticalAddition" first="687" second="458"]]'))!;
    expect(defaultRetainedCells(addition)).toEqual(["1:1", "1:2", "1:3", "2:1", "2:2", "2:3"]);
    expect(addition.staticCells).toContain("0:3");
  });
});

const emptyBoardCells = (grid: TableGrid): string[][] => {
  const retained = new Set(defaultRetainedCells(grid));
  return grid.cells.map((row, r) => row.map((value, c) => (retained.has(`${r}:${c}`) ? value : "")));
};

const capturedValues = (grid: TableGrid) =>
  generateTableLines(grid, detectTableOrientation(grid)).flatMap((line) => line.values);

const hasRowN = (grid: TableGrid) =>
  generateTableLines(grid, "row").some((line) => /^Row\s\d/.test(line.label))
  || generateTableLines(grid, "column").some((line) => /^Column\s\d/.test(line.label));

describe("NB-22 follow-up — Smart Table principle across Math Builders", () => {
  it("does not change Smart Table labels, header-retention, or default row orientation", () => {
    const smart = {
      objId: "t",
      label: "Table",
      headers: ["A", "B"],
      cells: [["3", "5"], ["8", "2"]],
      rows: 2,
      cols: 2,
    } as TableGrid;
    expect(isMathBuilderActivity(smart)).toBe(false);
    expect(defaultRetainedCells(smart)).toEqual([]);
    expect(generateTableLines(smart, "row").map((line) => line.label)).toEqual(["Row 1", "Row 2"]);
    expect(generateTableLines(smart, "column").map((line) => line.label)).toEqual(["A", "B"]);

    const plain = { ...smart, headers: ["", ""] };
    expect(defaultRetainedCells(plain)).toEqual(["0:0", "0:1"]);
    expect(generateTableLines(plain, "row")[0].label).toBe("Row 1");
  });

  it("multiplication: keeps the factors as given data, captures only digits, and opens working empty", () => {
    const grid = gridFromObject(objectFromExample('[[tool:mathBuilder kind="verticalMultiplication" first="36" second="24"]]'))!;
    expect(isMathBuilderActivity(grid)).toBe(true);
    expect(detectTableOrientation(grid)).toBe("row");
    expect(hasRowN(grid)).toBe(false);
    expect(defaultRetainedCells(grid).sort()).toEqual(
      (grid.structureAttrs?.givenCells as string[]).slice().sort(),
    );
    const captured = capturedValues(grid);
    expect(captured.every((value) => /^\d+$/.test(value))).toBe(true);
    expect(captured).not.toEqual(expect.arrayContaining(["Hundreds", "Tens", "Units", "×", "x", "+"]));
    const board = emptyBoardCells(grid);
    const given = new Set(defaultRetainedCells(grid));
    expect(board[0].every((value, c) => (given.has(`0:${c}`) ? value : value === ""))).toBe(true);
    // Partial products and the result start empty; the two factors stay.
    expect(board.at(-1)?.every((value) => value === "")).toBe(true);
    expect(board[0].join("")).not.toBe("");
    expect(board[1].join("")).not.toBe("");
  });

  it("base-10 addition and hundreds/tens/units keep the addends and leave carry and total empty", () => {
    const addition = gridFromObject(objectFromExample('[[tool:mathBuilder kind="verticalAddition" first="687" second="458"]]'))!;
    expect(detectTableOrientation(addition)).toBe("row");
    expect(hasRowN(addition)).toBe(false);
    expect(defaultRetainedCells(addition)).toEqual(["1:1", "1:2", "1:3", "2:1", "2:2", "2:3"]);
    expect(capturedValues(addition)).not.toEqual(expect.arrayContaining(["Hundreds", "Tens", "Units", "+"]));
    const board = emptyBoardCells(addition);
    expect(board[0].every((value) => value === "")).toBe(true);
    expect(board[1]).toEqual(["", "6", "8", "7"]);
    expect(board[2]).toEqual(["", "4", "5", "8"]);
    expect(board[3].every((value) => value === "")).toBe(true);
    expect(generateTableLines(addition, "row").map((line) => line.label)).toEqual([
      "Carry", "First number", "Second number", "Result",
    ]);

    const place = structureGridFromObject({
      objId: "pv",
      nodeType: "placeValueChart",
      family: "table",
      label: "Place value",
      afterLine: 0,
      attrs: { family: "placeValueChart", wholeHeaders: ["H", "T", "U"], rows: [["6", "8", "7"]] },
    })!;
    const placeGrid = { ...place, structureId: "placevaluechart" } as TableGrid;
    expect(isMathBuilderActivity(placeGrid)).toBe(true);
    expect(detectTableOrientation(placeGrid)).toBe("row");
    expect(placeGrid.headers).toEqual(["H", "T", "U"]);
    expect(defaultRetainedCells(placeGrid)).toEqual([]);
    expect(hasRowN(placeGrid)).toBe(false);
    expect(capturedValues(placeGrid)).toEqual(["6", "8", "7"]);
    expect(emptyBoardCells(placeGrid)).toEqual([["", "", ""]]);
  });

  it("number-base conversion retains the first base and start value, and never captures the radix column", () => {
    const grid = gridFromObject(objectFromExample('[[tool:mathBuilder kind="baseConversion" decimal="25" base="2"]]'))!;
    expect(detectTableOrientation(grid)).toBe("row");
    expect(hasRowN(grid)).toBe(false);
    expect(defaultRetainedCells(grid)).toEqual(["0:0", "0:1"]);
    expect(capturedValues(grid)).toEqual(["25", "1", "12", "0", "6", "0", "3", "1", "1", "1"]);
    expect(capturedValues(grid).every((value) => value !== "2" || false)).toBe(true);
    expect(emptyBoardCells(grid)[0]).toEqual(["2", "25", ""]);
    expect(emptyBoardCells(grid).slice(1).every((row) => row.every((value) => value === ""))).toBe(true);
  });

  it("LCM, HCF and prime ladders retain the starting numbers and leave working empty", () => {
    const lcm = gridFromObject(objectFromExample('[[tool:mathBuilder kind="lcmLadder" divisors="2|3|2|2|3" rows="18|24;9|12;3|4;3|2;3|1;1|1"]]'))!;
    const hcf = gridFromObject(objectFromExample('[[tool:mathBuilder kind="hcfLadder" divisors="2|2|3" rows="48|60;24|30;12|15;4|5"]]'))!;
    const prime = gridFromObject(objectFromExample('[[tool:mathBuilder kind="primeLadder" divisors="2|2|3|7" rows="84;42;21;7;1"]]'))!;
    for (const grid of [lcm, hcf, prime]) {
      expect(detectTableOrientation(grid)).toBe("row");
      expect(hasRowN(grid)).toBe(false);
      expect(defaultRetainedCells(grid).sort()).toEqual(
        (grid.structureAttrs?.givenCells as string[]).slice().sort(),
      );
      const board = emptyBoardCells(grid);
      const given = new Set(defaultRetainedCells(grid));
      expect(board[0].filter((_, c) => given.has(`0:${c}`)).every(Boolean)).toBe(true);
      expect(board.slice(1).flat().every((value) => value === "")).toBe(true);
      expect(capturedValues(grid).some((value) => /^(?:LCM|HCF|R)$/i.test(value))).toBe(false);
    }
    expect(emptyBoardCells(lcm)[0]).toEqual(["", "18", "24"]);
    expect(emptyBoardCells(hcf)[0]).toEqual(["", "48", "60"]);
    expect(emptyBoardCells(prime)[0]).toEqual(["", "84"]);
  });

  it("factor tree retains the root and leaves factors empty; captured values are only the numbers in the tree", () => {
    const grid = gridFromObject(objectFromExample('[[tool:mathBuilder kind="factorTree" number="84"]]'))!;
    expect(hasRowN(grid)).toBe(false);
    expect(defaultRetainedCells(grid)).toEqual(["0:0"]);
    expect(capturedValues(grid).every((value) => /^\d+$/.test(value))).toBe(true);
    expect(emptyBoardCells(grid)[0][0]).toBe("84");
    expect(emptyBoardCells(grid).flat().slice(1).every((value) => value === "")).toBe(true);
  });

  it("bar and pie charts capture the values, retain none, and start empty for students to rebuild", () => {
    const bar = gridFromObject(objectFromExample('[[tool:mathBuilder kind="barChart" labels="Mon|Tue|Wed" values="5|8|3" axisMax="10" axisLabel="Books"]]'))!;
    const pie = gridFromObject(objectFromExample('[[tool:mathBuilder kind="pieChart" labels="Books|Games|Sports" angles="180|120|60"]]'))!;
    for (const grid of [bar, pie]) {
      expect(isMathBuilderActivity(grid)).toBe(true);
      expect(defaultRetainedCells(grid)).toEqual([]);
      expect(hasRowN(grid)).toBe(false);
      expect(capturedValues(grid).some((value) => /^(?:Mon|Tue|Wed|Books|Games|Sports)$/.test(value))).toBe(false);
      expect(emptyBoardCells(grid).flat().every((value) => value === "")).toBe(true);
    }
    expect(capturedValues(bar)).toEqual(["5", "8", "3"]);
    expect(capturedValues(pie)).toEqual(["180", "120", "60"]);
  });

  it("still leaves number-base addition fully empty and does not label its lines Row N", () => {
    const grid = gridFromObject(objectFromExample('[[tool:mathBuilder kind="baseAddition" first="1011" second="110" base="2"]]'))!;
    expect(defaultRetainedCells(grid)).toEqual([]);
    expect(hasRowN(grid)).toBe(false);
    expect(detectTableOrientation(grid)).toBe("row");
    expect(generateTableLines(grid, "row").map((line) => line.label)).toEqual([
      "Carry", "First number", "Second number", "Result",
    ]);
  });
});
