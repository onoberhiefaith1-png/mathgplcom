import { describe, expect, it } from "vitest";
import { keepPreparedFloatingLines, hasPlayableFloatingSteps } from "../keepPreparedFloatingLines";
import { compileAuthoredFloatingLines } from "../authoredFloatingLines";
import { generateTableLines, gridFromObject } from "@/lib/floating/tableGrid";
import { verticalWorking } from "@/lib/lessonnotes/assets/verticalWorking";
import type { SolutionObject } from "@/lib/floating/solutionItems";
import { buildReservoirs } from "@/lib/smartboard/presentation";

const nbaObject = () => {
  const solution = verticalWorking("baseAddition", { first: "1011", second: "110", base: "2" })!;
  const attrs = { mathBuilder: "baseAddition", ...solution };
  return {
    objId: "nba",
    nodeType: "mathVisual",
    family: "builderVertical",
    label: "Number-base addition",
    afterLine: 0,
    attrs: { visual: "builderVertical", attrs },
  } as unknown as SolutionObject;
};

const generatedLines = () => {
  const grid = gridFromObject(nbaObject())!;
  return generateTableLines(grid, "row").map((g, i) => ({
    lineId: `row-${i}`,
    equation: g.values.join("  "),
    fillers: g.values,
    containers: [] as string[],
    arrangement: g.values.map((_, j) => j),
    table: { objId: "nba", label: g.label, orientation: "row" as const, cellKeys: g.cellKeys, grid },
  }));
};

describe("keepPreparedFloatingLines", () => {
  it("keeps generated NBA table groups that have no sourceUid when the table is still highlighted", () => {
    const highlights = [{ uid: "table-highlight", object: { objId: "nba" } }];
    const lines = generatedLines();
    expect(lines.every((l) => !('sourceUid' in l && (l as { sourceUid?: string }).sourceUid))).toBe(true);
    const kept = keepPreparedFloatingLines(highlights, lines);
    expect(kept).toHaveLength(4);
    expect(kept.map((l) => l.fillers)).toEqual([
      ["1", "1", "1"],
      ["1", "0", "1", "1"],
      ["1", "1", "0"],
      ["1", "0", "0", "0", "1"],
    ]);
    expect(hasPlayableFloatingSteps(kept)).toBe(true);
  });

  it("drops the table groups when that object is no longer highlighted", () => {
    const highlights = [{ uid: "other", payload: "x=1" }];
    const kept = keepPreparedFloatingLines(highlights, generatedLines());
    expect(kept).toHaveLength(0);
    expect(hasPlayableFloatingSteps(kept)).toBe(false);
  });

  it("still keeps ordinary text lines by sourceUid", () => {
    const highlights = [{ uid: "line-a", payload: "1+1=2" }];
    const lines = [
      { lineId: "a", sourceUid: "line-a", equation: "1+1=2", fillers: ["1", "+", "1", "=", "2"] },
      { lineId: "gone", sourceUid: "line-b", equation: "2+2=4", fillers: ["2"] },
    ];
    expect(keepPreparedFloatingLines(highlights, lines).map((l) => l.lineId)).toEqual(["a"]);
  });
});

describe("assign sees playable steps for a prepared NBA table", () => {
  it("compileAuthoredFloatingLines and the lesson reservoir keep the generated chips", () => {
    const object = nbaObject();
    const lines = generatedLines();
    const highlights = [{ uid: "table-highlight", payload: "", object }];
    const compiled = compileAuthoredFloatingLines({ lines, highlights, questionId: "q" });
    expect(compiled.filter((l) => (l.fillers?.length ?? 0) > 0)).toHaveLength(4);
    expect(hasPlayableFloatingSteps(compiled)).toBe(true);

    const sections = [{
      id: "section", notebook_id: "notebook", kind: "example", order_index: 0, loose: [],
      subsections: [{
        id: "question", section_id: "section", order_index: 0,
        blocks: [
          { id: "problem", section_id: "section", subsection_id: "question", kind: "problem", content_ascii: "Evaluate 1011_2+110_2", order_index: 0 },
          { id: "solution", section_id: "section", subsection_id: "question", kind: "solution", content_ascii: "", order_index: 1 },
        ],
        floating_highlights: highlights,
        floating_lines: lines,
      }],
    }];
    const [reservoir] = buildReservoirs(sections as any);
    expect(reservoir.fragments).toEqual(["1", "1", "1", "1", "0", "1", "1", "1", "1", "0", "1", "0", "0", "0", "1"]);
    expect(reservoir.lines.length).toBeGreaterThanOrEqual(4);
  });
});

describe("generateTableLines omits empty padding cells from a carry group", () => {
  it("the 111 carry line has three chips and no empty value slot", () => {
    const grid = gridFromObject(nbaObject())!;
    const [carry] = generateTableLines(grid, "row");
    expect(carry.values).toEqual(["1", "1", "1"]);
    expect(carry.cellKeys).toEqual(["0:0", "0:1", "0:2"]);
    expect(carry.cellKeys).toHaveLength(carry.values.length);
  });
});
