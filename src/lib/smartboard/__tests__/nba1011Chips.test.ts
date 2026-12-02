import { describe, expect, it } from "vitest";
import { generateTableLines, gridFromObject, type TableGrid } from "@/lib/floating/tableGrid";
import type { SolutionObject } from "@/lib/floating/solutionItems";
import { verticalWorking } from "@/lib/lessonnotes/assets/verticalWorking";
import type { ReservoirLine, SmartboardLessonSource } from "@/lib/smartboard/presentation";
import {
  buildTableGroups,
  chipsForTableLine,
  expectedTokensForLine,
  isCellCorrect,
  tableValidation,
  type TableGroup,
} from "@/lib/smartboard/tableActivity";

/** 1011₂ + 110₂ — the first addend should be 1 0 1 1, not a padded or off-by-one 0 1 1 1 0. */
const nba1011Grid = (): TableGrid => {
  const solution = verticalWorking("baseAddition", { first: "1011", second: "110", base: "2" })!;
  const object = {
    objId: "nba-1011",
    nodeType: "mathVisual",
    family: "builderVertical",
    label: "Number-base addition",
    afterLine: 0,
    attrs: { visual: "builderVertical", attrs: { mathBuilder: "baseAddition", ...solution } },
  } as unknown as SolutionObject;
  return gridFromObject(object)!;
};

/** A stale capture that starts one token late and pads an empty place as 0. */
const STALE_FIRST_ADDEND_CHIPS = ["0", "1", "1", "1", "0"];

const nba1011BoardSource = (staleFirstAddend = false): SmartboardLessonSource => {
  const grid = nba1011Grid();
  const generated = generateTableLines(grid, "row");
  const fragments: string[] = [];
  const lines: ReservoirLine[] = generated.map((line, index) => {
    const fillers = staleFirstAddend && index === 1 ? [...STALE_FIRST_ADDEND_CHIPS] : [...line.values];
    const start = fragments.length;
    fragments.push(...fillers);
    return {
      equation: fillers.join("  "),
      fillers,
      containers: [],
      fragmentStart: start,
      fragmentEnd: fragments.length,
      lineId: `t1.${index + 1}`,
      marks: 2,
      table: {
        objId: grid.objId,
        label: line.label,
        orientation: "row",
        cellKeys: line.cellKeys,
        retained: [],
        manual: false,
        grid,
      },
    };
  });
  return {
    title: "Number-base addition — test",
    beats: [{
      id: "nba-1011-q",
      kind: "problem",
      caption: "Exercise 1",
      content: "Evaluate 1011₂+110₂, expressing your answer in base two",
      sectionId: "exercise-1",
      sectionLabel: "Exercise 1",
      sectionKind: "exercise",
    }],
    reservoirs: [{
      beatId: "nba-1011-q",
      caption: "Exercise 1",
      fragments,
      lines,
    }],
  };
};

const firstAddendGroup = (stale = false): { group: TableGroup; lineIdx: number } => {
  const groups = buildTableGroups(nba1011BoardSource(stale).reservoirs[0].lines);
  const group = groups[0];
  return { group, lineIdx: group.memberLineIdxs[1] };
};

describe("NB-23b number-base addition chips and grading", () => {
  it("the first addend group is exactly 1 0 1 1, with no padded 0", () => {
    const grid = nba1011Grid();
    expect(generateTableLines(grid, "row")[1]?.values).toEqual(["1", "0", "1", "1"]);
    const { group, lineIdx } = firstAddendGroup();
    expect(expectedTokensForLine(group, lineIdx)).toEqual(["1", "0", "1", "1"]);
  });

  it("corrects a stale off-by-one capture of 0 1 1 1 0 back to 1 0 1 1", () => {
    expect(STALE_FIRST_ADDEND_CHIPS).toEqual(["0", "1", "1", "1", "0"]);
    const { group, lineIdx } = firstAddendGroup(true);
    expect(group.memberLineIdxs.length).toBe(4);
    expect(nba1011BoardSource(true).reservoirs[0].lines[1].fillers).toEqual(STALE_FIRST_ADDEND_CHIPS);
    expect(chipsForTableLine(group, lineIdx, STALE_FIRST_ADDEND_CHIPS)).toEqual(["1", "0", "1", "1"]);
  });

  it("does not count the empty padded place in Row 2, and grades a placed 1 0 1 1 as complete", () => {
    const { group, lineIdx } = firstAddendGroup();
    const empty = tableValidation(group, {}, lineIdx);
    expect(empty.activeTrack?.label).toBe("Row 2");
    expect(empty.activeTrack?.cells.filter((cell) => cell.status !== "retained")).toHaveLength(4);
    expect(empty.activeTrack?.cells.filter((cell) => cell.status === "correct")).toHaveLength(0);
    expect(isCellCorrect(group, {}, "1:0")).toBe(true); // leading pad, left blank

    const entries = { "1:1": "1", "1:2": "0", "1:3": "1", "1:4": "1" };
    const filled = tableValidation(group, entries, lineIdx);
    expect(filled.activeTrack?.cells.every((cell) => cell.status === "correct")).toBe(true);
    expect(filled.activeTrack?.complete).toBe(true);
    expect(isCellCorrect(group, entries, "1:1")).toBe(true);
    expect(isCellCorrect(group, { "1:1": "0" }, "1:1")).toBe(false);
  });
});
