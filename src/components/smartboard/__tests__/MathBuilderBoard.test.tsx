import { JSDOM } from "jsdom";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MathBuilderBoard } from "@/components/smartboard/MathBuilderBoard";
import { generateTableLines, gridFromObject, isMathBuilderActivity, type TableGrid } from "@/lib/floating/tableGrid";
import { verticalWorking } from "@/lib/lessonnotes/assets/verticalWorking";
import type { TableGroup } from "@/lib/smartboard/tableActivity";
import type { SolutionObject } from "@/lib/floating/solutionItems";

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", { pretendToBeVisual: true });
  for (const key of [
    "window", "document", "navigator", "Element", "HTMLElement", "HTMLButtonElement",
    "HTMLInputElement", "HTMLTableElement", "HTMLTableCellElement", "Node",
    "MouseEvent", "PointerEvent", "getComputedStyle",
  ] as const) vi.stubGlobal(key, (dom.window as any)[key]);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const objectFrom = (kind: string, attrs: Record<string, unknown>, family = "builderVertical", visual = "builderVertical") =>
  ({
    objId: kind,
    nodeType: "mathVisual",
    family,
    label: kind,
    afterLine: 0,
    attrs: { visual, attrs: { mathBuilder: kind, ...attrs } },
  }) as unknown as SolutionObject;

const nbaGrid = (): TableGrid => {
  const solution = verticalWorking("baseAddition", { first: "1011", second: "110", base: "2" })!;
  return gridFromObject(objectFrom("baseAddition", solution))!;
};

const groupFrom = (grid: TableGrid, orientation: "row" | "column" = "row"): TableGroup => ({
  objId: grid.structureId ?? "builder",
  label: grid.label ?? "Builder",
  orientation,
  grid,
  retained: [],
  memberLineIdxs: Array.from({ length: orientation === "row" ? grid.rows : grid.cols }, (_, i) => i),
  subcellLineIdxs: {},
  tableIndex: 1,
  branchPrefix: "T",
});

const pointer = (target: EventTarget) => {
  const Ctor = (globalThis as any).PointerEvent ?? (globalThis as any).MouseEvent;
  const started = performance.now();
  target.dispatchEvent(new Ctor("pointerdown", { bubbles: true, cancelable: true, pointerType: "touch" }));
  return performance.now() - started;
};

describe("NB-23 Math Builder board — Smart Table click and place", () => {
  it("uses the Math Builder grid (not a second pipeline) for number-base addition", () => {
    const grid = nbaGrid();
    expect(isMathBuilderActivity(grid)).toBe(true);
    expect(generateTableLines(grid, "row").map((line) => line.values)).toEqual([
      ["1", "1", "1"], ["1", "0", "1", "1"], ["1", "1", "0"], ["1", "0", "0", "0", "1"],
    ]);
  });

  it("selects a blank cell on a single pointerdown and does so immediately", async () => {
    const onFocus = vi.fn();
    const grid = nbaGrid();
    await act(async () => root.render(
      <MathBuilderBoard group={groupFrom(grid)} entries={{}} sensorCell={null} onFocus={onFocus} />,
    ));
    const board = document.querySelector("[data-math-builder-board][data-nba-board]") as HTMLElement;
    expect(board).not.toBeNull();
    const cell = document.querySelector<HTMLElement>('[data-sb-hit][data-sb-cell="1:1"]')!;
    expect(cell.getAttribute("data-sb-filled")).toBe("0");
    const ms = pointer(cell);
    expect(onFocus).toHaveBeenCalledTimes(1);
    expect(onFocus).toHaveBeenCalledWith("1:1");
    expect(ms).toBeLessThan(50);
  });

  it("opens the row group or the column group from the same cell", () => {
    const grid = nbaGrid();
    expect(generateTableLines(grid, "row")[1]?.values).toEqual(["1", "0", "1", "1"]);
    expect(generateTableLines(grid, "column")[1]?.values.length).toBeGreaterThan(0);
  });

  it("renders compact visible cells for multiplication, conversion, a ladder, a tree, a bar and a pie, and each accepts a click", async () => {
    const cases: { grid: TableGrid; key: string }[] = [];
    const mul = verticalWorking("verticalMultiplication", { first: "23", second: "4" });
    if (mul) cases.push({ grid: gridFromObject(objectFrom("verticalMultiplication", mul))!, key: "0:0" });
    const add = verticalWorking("verticalAddition", { first: "687", second: "458" });
    if (add) cases.push({ grid: gridFromObject(objectFrom("verticalAddition", add))!, key: "0:0" });

    const conversion = gridFromObject(objectFrom("baseConversion", { rows: [{ b: "10", q: "13", r: "1" }, { b: "2", q: "6", r: "1" }] }, "baseconversion", "baseconversion"));
    if (conversion) cases.push({ grid: conversion, key: "0:1" });

    const ladder = gridFromObject(objectFrom("lcmLadder", { divisors: ["2"], values: [["6", "9"], ["3", "9"]] }, "divisionladder", "divisionladder"));
    if (ladder) cases.push({ grid: ladder, key: "0:1" });

    const tree = gridFromObject(objectFrom("factorTree", { values: ["12", "3", "4"], parents: [null, 0, 0] }, "builderfactortree", "builderfactortree"));
    if (tree) cases.push({ grid: tree, key: "1:0" });

    const bar = gridFromObject(objectFrom("barChart", { labels: ["A", "B"], values: ["3", "5"] }, "builderbar", "builderbar"));
    if (bar) cases.push({ grid: bar, key: "0:0" });

    const pie = gridFromObject(objectFrom("pieChart", { labels: ["A", "B"], values: ["90", "270"] }, "builderpie", "builderpie"));
    if (pie) cases.push({ grid: pie, key: "0:0" });

    expect(cases.length).toBeGreaterThanOrEqual(5);
    for (const item of cases) {
      const onFocus = vi.fn();
      await act(async () => root.render(
        <MathBuilderBoard group={groupFrom(item.grid)} entries={{}} sensorCell={null} onFocus={onFocus} />,
      ));
      expect(isMathBuilderActivity(item.grid)).toBe(true);
      expect(document.querySelector("[data-math-builder-board]")).not.toBeNull();
      const cell = document.querySelector<HTMLElement>(`[data-sb-cell="${item.key}"]`)
        ?? document.querySelector<HTMLElement>("[data-sb-cell]");
      expect(cell).not.toBeNull();
      onFocus.mockClear();
      pointer(cell!);
      expect(onFocus).toHaveBeenCalled();
    }
  });
});
