import { DivisionWorkingBuilder } from "@/components/lessonnotes/extensions/visuals/mathBuilders/DivisionWorkingBuilder";
import { JSDOM } from "jsdom";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MathBuilderBoard } from "@/components/smartboard/MathBuilderBoard";
import TableActivityStage from "@/components/smartboard/TableActivityStage";
import { generateTableLines, gridFromObject, holdStructureTokens, isMathBuilderActivity, type TableGrid } from "@/lib/floating/tableGrid";
import { divisionWorking, longDivisionLayout } from "@/lib/lessonnotes/assets/divisionWorking";
import { verticalWorking } from "@/lib/lessonnotes/assets/verticalWorking";
import { chipsForTableLine, lineIdxForCell, type TableGroup } from "@/lib/smartboard/tableActivity";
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
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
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
  it("preserves the polynomial structure on a blank board and opens its saved shuffled set", async () => {
    const solution = divisionWorking("polynomialLongDivision", { dividend: "2s^{3}-3s^{2}+4s-7", divisor: "s-2" })!;
    const grid = gridFromObject(objectFrom("polynomialLongDivision", { ...solution }, "builderDivision", "builderDivision"))!;
    const group = groupFrom(grid);
    group.memberCellKeys = { 0: ["0:2", "0:3", "0:4"], 1: ["1:0", "1:1"] };
    const shuffled = ["+6", "2s^{2}", "+s"];
    const onFocus = vi.fn();
    expect(holdStructureTokens(grid, null)).toBe(true);
    expect(holdStructureTokens(grid, "0:2")).toBe(false);
    expect(lineIdxForCell(group, "1:1")).toBe(1);
    expect(chipsForTableLine(group, 0, shuffled)).toBe(shuffled);
    expect(chipsForTableLine(group, 1, ["wrong"])).toEqual(["s", "-2"]);
    await act(async () => root.render(<MathBuilderBoard group={group} entries={{}} sensorCell={null} onFocus={onFocus} />));
    expect(host.querySelectorAll('[data-division-layout] tr')).toHaveLength(8);
    expect(host.querySelector('[data-sb-cell="0:2"]')?.textContent?.trim()).toBe("");
    expect(host.querySelector('[data-sb-cell="1:0"]')?.textContent?.trim()).toBe("");
    const first = host.querySelector<HTMLButtonElement>('[data-sb-cell="0:2"] button')!;
    const second = host.querySelector<HTMLButtonElement>('[data-sb-cell="1:0"] button')!;
    const hover = (el: HTMLElement) => {
      const event = new MouseEvent("pointerover", { bubbles: true });
      Object.defineProperty(event, "pointerType", { value: "mouse" });
      el.dispatchEvent(event);
    };
    await act(async () => { hover(first); pointer(first); first.focus(); });
    expect(onFocus).not.toHaveBeenCalled();
    await act(async () => { first.click(); hover(second); second.focus(); });
    expect(onFocus).toHaveBeenCalledExactlyOnceWith("0:2");
    await act(async () => root.render(<MathBuilderBoard group={group} entries={{ "0:2": shuffled[1] }} sensorCell="0:2" onFocus={onFocus} />));
    expect(host.querySelectorAll('[data-sb-filled="1"]')).toHaveLength(1);
    expect(host.querySelector('[data-sb-cell="0:2"] sup')?.textContent).toBe("2");
    await act(async () => second.click());
    expect(onFocus).toHaveBeenLastCalledWith("1:0");
  });

  it("keeps regular long-division rules and exposes only authored digit locations", async () => {
    const grid = gridFromObject(objectFrom("longDivision", longDivisionLayout("936", "24")!, "longDivision", "longDivision"))!;
    await act(async () => root.render(<MathBuilderBoard group={groupFrom(grid)} entries={{}} sensorCell={null} onFocus={vi.fn()} />));
    expect(host.querySelectorAll('[data-division-layout="longDivision"] tr')).toHaveLength(6);
    expect(host.querySelector('[data-sb-cell="0:1"]')).toBeNull();
    expect(host.querySelector('[data-sb-cell="1:0"]')?.textContent?.trim()).toBe("");
    expect(host.querySelector<HTMLElement>('[data-sb-cell="1:1"]')?.style.borderTop).toContain("solid");
  });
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

describe("NB-23b invisible NBA board, carry row and chips", () => {
  it("keeps the board invisible until the sensor lands on a cell, and keeps the two rule lines", async () => {
    const grid = nbaGrid();
    await act(async () => root.render(
      <MathBuilderBoard group={groupFrom(grid)} entries={{}} sensorCell={null} onFocus={() => {}} />,
    ));
    const board = document.querySelector("[data-nba-board]") as HTMLElement;
    const empty = board.querySelector<HTMLElement>('[data-sb-cell="1:1"]')!;
    expect(empty.getAttribute("data-sb-filled")).toBe("0");
    expect(empty.getAttribute("data-sb-sensor")).toBeNull();
    const emptyStyle = empty.style;
    expect(emptyStyle.borderColor === "transparent" || emptyStyle.borderWidth === "0").toBe(true);

    await act(async () => root.render(
      <MathBuilderBoard group={groupFrom(grid)} entries={{}} sensorCell="1:1" onFocus={() => {}} />,
    ));
    const sensor = document.querySelector<HTMLElement>('[data-sb-cell="1:1"]')!;
    expect(sensor.getAttribute("data-sb-sensor")).toBe("1");
    expect(sensor.style.background || sensor.style.backgroundColor || sensor.style.outline).toBeTruthy();
    expect(sensor.style.outline).toContain("solid");

    const second = document.querySelector<HTMLElement>('[data-working-row="Second number"]')!;
    const result = document.querySelector<HTMLElement>('[data-working-row="Result"]')!;
    // Rule lines are em of the board text, so they scale with the zoom.
    expect(second.style.borderBottom).toContain("0.07em");
    expect(result.style.borderTop).toContain("0.07em");
    const headings = [...document.querySelectorAll("thead th")].map((el) => el.textContent?.trim()).filter(Boolean);
    expect(headings.length).toBeGreaterThan(0);
    expect(document.querySelector("[data-base-label]")?.textContent).toBe("2");
  });

  it("draws the carry row at half size with an R label, and shrinks placed values there", async () => {
    const grid = nbaGrid();
    await act(async () => root.render(
      <MathBuilderBoard group={groupFrom(grid)} entries={{ "0:0": "1" }} sensorCell="0:0" onFocus={() => {}} />,
    ));
    const row = document.querySelector("[data-carry-row]") as HTMLElement;
    expect(row).not.toBeNull();
    expect(row.querySelector("[data-carry-label]")?.textContent).toBe("R");
    const cell = row.querySelector<HTMLElement>('[data-sb-cell="0:0"]')!;
    expect(cell.getAttribute("data-sb-carry")).toBe("1");
    expect(cell.textContent?.trim()).toBe("1");
    // Half-size font on the same em box: a carry cell is half a value cell.
    expect(cell.style.height).toBe("1.6em");
    expect(cell.style.fontSize).toBe("0.5em");
  });

  it("places a clicked floating-number chip into the sensor cell immediately", async () => {
    const onEntry = vi.fn();
    const group = groupFrom(nbaGrid());
    await act(async () => root.render(
      <TableActivityStage
        group={group}
        insertion={{ key: "1:1", nonce: 1, source: "1" }}
        activeLineIdx={1}
        entries={{}}
        sensorCell="1:1"
        open
        editable
        onOpenChange={() => {}}
        onActivateLine={() => {}}
        onSensorCell={() => {}}
        onEntry={onEntry}
      />,
    ));
    expect(onEntry).toHaveBeenCalledWith("1:1", "1");
    expect(document.querySelector("[data-nba-board]")).not.toBeNull();
  });
});

it("builds polynomial long division from the structural math input and its power shortcut", async () => {
  // React loads before this JSDOM window and uses its input event fallback.
  Object.assign(window.HTMLInputElement.prototype, { attachEvent() {}, detachEvent() {} });
  const onChange = vi.fn();
  const button = (label: string) => [...host.querySelectorAll("button")].find(
    (control) => (control.getAttribute("aria-label") ?? control.textContent?.trim()) === label,
  )!;
  await act(async () => root.render(<DivisionWorkingBuilder attrs={{ mathBuilder: "polynomialLongDivision" }} onChange={onChange} selected />));
  const type = async (label: string, keys: string[]) => {
    await act(async () => button("Edit " + label.toLowerCase()).click());
    const input = host.querySelector(`input[aria-label="${label}"]`)!;
    for (const key of keys) {
      await act(async () => input.dispatchEvent(new window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })));
    }
    await act(async () => input.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
  };
  await type("Divisor", ["s", "#", "#", "1", "ArrowRight", "-", "2"]);
  await type("Dividend", ["s", "#", "#", "1", "ArrowRight", "#", "2", "ArrowRight", "-", "4"]);
  await act(async () => button("Build working").click());
  expect(onChange).toHaveBeenCalledWith(expect.objectContaining({
    divisorExpression: "s_{1}-2", dividendExpression: "s_{1}^{2}-4",
    rows: expect.arrayContaining([expect.objectContaining({ role: "Remainder", values: ["", "", "", "", "0"] })]),
  }));
});
