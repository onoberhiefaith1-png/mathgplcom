import { JSDOM } from "jsdom";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import TableWorkspace from "./TableWorkspace";
import { StructureStage } from "@/components/structures/StructureStage";
import { generateTableLines, gridFromObject, type TableGrid } from "@/lib/floating/tableGrid";
import { verticalWorking } from "@/lib/lessonnotes/assets/verticalWorking";
import type { SolutionObject } from "@/lib/floating/solutionItems";

let dom: { window: Window & typeof globalThis };
let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", { pretendToBeVisual: true });
  for (const key of [
    "window", "document", "navigator", "HTMLElement", "HTMLButtonElement", "HTMLInputElement",
    "HTMLTextAreaElement", "Node", "MouseEvent", "getComputedStyle", "requestAnimationFrame",
    "innerHeight", "innerWidth",
  ] as const) vi.stubGlobal(key, (dom.window as any)[key]);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

const nbaGrid = (): TableGrid => {
  const solution = verticalWorking("baseAddition", { first: "1011", second: "110", base: "2" })!;
  const attrs = { mathBuilder: "baseAddition", ...solution };
  const object = {
    objId: "nba",
    nodeType: "mathVisual",
    family: "builderVertical",
    label: "Number-base addition",
    afterLine: 0,
    attrs: { visual: "builderVertical", attrs },
  } as unknown as SolutionObject;
  return gridFromObject(object)!;
};

const workspaceProps = (grid: TableGrid, extra: Record<string, unknown> = {}) => ({
  grid,
  orientation: "row" as const,
  retained: [],
  retentionMode: false,
  activeCells: [] as string[],
  manualActive: false,
  lineCount: 0,
  onOrientationChange: () => {},
  onGenerate: () => {},
  onToggleRetention: () => {},
  onAddLine: () => {},
  onCellClick: () => {},
  ...extra,
});

describe("NB-22 number-base addition floating page and board cells", () => {
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
    dom.window.close();
  });

  it("keeps the structure, Row/Column and Generate, and does not render the value boxes under the table", async () => {
    const grid = nbaGrid();
    await act(async () => root.render(<TableWorkspace {...workspaceProps(grid)} />));
    expect(document.querySelector("[data-orientation='row']")?.textContent).toContain("Row");
    expect(document.querySelector("[data-orientation='column']")?.textContent).toContain("Column");
    expect(document.body.textContent).toContain("Generate");
    expect(document.querySelector("[data-structure-value-grid]")).toBeNull();
    expect(document.querySelector("[data-place-value]")?.getAttribute("data-place-value")).toBe("16");
    expect(document.querySelector("[data-base-label]")?.textContent).toBe("2");
    // The completed working is visible in the teacher structure (the note), but
    // those digits are not repeated as a box grid under it.
    expect(generateTableLines(grid, "row").map((line) => line.values)).toEqual([
      ["1", "1", "1"], ["1", "0", "1", "1"], ["1", "1", "0"], ["1", "0", "0", "0", "1"],
    ]);
  });

  it("still shows the value-box grid under other Math Builder structures", async () => {
    const solution = verticalWorking("verticalAddition", { first: "687", second: "458" })!;
    const attrs = { mathBuilder: "verticalAddition", ...solution };
    const object = {
      objId: "add",
      nodeType: "mathVisual",
      family: "builderVertical",
      label: "Addition",
      afterLine: 0,
      attrs: { visual: "builderVertical", attrs },
    } as unknown as SolutionObject;
    const grid = gridFromObject(object)!;
    await act(async () => root.render(<TableWorkspace {...workspaceProps(grid)} />));
    expect(document.querySelector("[data-structure-value-grid]")).not.toBeNull();
  });

  it("shows empty number-base-addition board cells with no box until the sensor lands, then the cell is marked", async () => {
    const grid = nbaGrid();
    const empty = grid.cells.map((row) => row.map(() => ""));
    await act(async () => root.render(
      <StructureStage
        structureId="buildervertical"
        structureAttrs={grid.structureAttrs ?? {}}
        cells={empty}
        editable
      />,
    ));
    const board = document.querySelector("[data-nba-board]") as HTMLElement;
    expect(board).not.toBeNull();
    const first = board.querySelector<HTMLElement>('[data-sb-cell="1:1"]')!;
    expect(first.getAttribute("data-sb-filled")).toBe("0");
    expect(first.getAttribute("data-sb-sensor")).toBeNull();
    expect(first.textContent?.trim()).toBe("");

    await act(async () => {
      root.render(
        <StructureStage
          structureId="buildervertical"
          structureAttrs={grid.structureAttrs ?? {}}
          cells={empty}
          editable
          sensorCell="1:1"
        />,
      );
    });
    const focused = document.querySelector<HTMLElement>('[data-sb-cell="1:1"]')!;
    expect(focused.getAttribute("data-sb-sensor")).toBe("1");
    expect(document.querySelector('[data-sb-cell="1:2"]')?.getAttribute("data-sb-sensor")).toBeNull();

    await act(async () => {
      root.render(
        <StructureStage
          structureId="buildervertical"
          structureAttrs={grid.structureAttrs ?? {}}
          cells={empty.map((row, r) => row.map((value, c) => (r === 1 && c === 1 ? "1" : value)))}
          editable
          sensorCell="1:1"
        />,
      );
    });
    const placed = document.querySelector<HTMLElement>('[data-sb-cell="1:1"]')!;
    expect(placed.getAttribute("data-sb-filled")).toBe("1");
    expect(placed.textContent).toContain("1");
  });
});
