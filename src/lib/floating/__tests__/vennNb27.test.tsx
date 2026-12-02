import { JSDOM } from "jsdom";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { gridFromObject, type TableGrid } from "@/lib/floating/tableGrid";
import { attrsWithGrid } from "@/lib/floating/structureGrid";
import { dropEmptyVennLines, moveVennValue, unassignedVennKeys, vennValueKeys } from "@/lib/floating/vennLines";
import { normalizeVennShading, parseVennUniversal, vennGridRow } from "@/lib/lessonnotes/assets/vennWorking";
import {
  buildTableGroups,
  cellKeysForLine,
  chipsForTableLine,
  isCellCorrect,
  lineIdxForCell,
} from "@/lib/smartboard/tableActivity";
import type { FloatingLine } from "@/lib/lessonnotes/floatingCompile";
import type { SolutionObject } from "@/lib/floating/solutionItems";
import { MathBuilderBoard } from "@/components/smartboard/MathBuilderBoard";
import { VennBuilder } from "@/components/lessonnotes/extensions/visuals/mathBuilders/MathBuilderVisuals";

const vennObject = (attrs: Record<string, unknown>) => ({
  objId: "venn-1",
  nodeType: "mathVisual",
  family: "builderVenn",
  label: "Venn",
  afterLine: 0,
  attrs: { visual: "builderVenn", attrs: { mathBuilder: "venn", labels: ["Tea", "Coffee"], ...attrs } },
}) as unknown as SolutionObject;

const vennGrid = (attrs: Record<string, unknown>): TableGrid => gridFromObject(vennObject(attrs))!;

const oneLine = (grid: TableGrid): FloatingLine => {
  const keys = vennValueKeys(grid as any);
  const fillers = keys.map((k) => grid.cells[0][Number(k.split(":")[1])]);
  return {
    lineId: "L1", equation: fillers.join("  "), fillers, containers: [], arrangement: fillers.map((_, i) => i),
    table: { objId: grid.objId, orientation: "row", cellKeys: keys, retained: [], manual: false, grid: grid as any },
  };
};

const emptyLine = (grid: TableGrid, lineId: string): FloatingLine => ({
  lineId, equation: "", fillers: [], containers: [], arrangement: [],
  table: { objId: grid.objId, orientation: "row", cellKeys: [], retained: [], manual: true, grid: grid as any },
});

describe("NB-27 Venn data", () => {
  it("parses the universal label and keeps old diagrams at four regions", () => {
    expect(parseVennUniversal("ξ = 60")).toMatchObject({ prefix: "ξ =", value: "60", placeable: true });
    expect(parseVennUniversal("ξ =")).toMatchObject({ value: "", placeable: true });
    expect(parseVennUniversal("ξ = students")).toMatchObject({ placeable: false });
    expect(vennGridRow({ values: ["12", "5", "8", "35"] })).toEqual(["12", "5", "8", "35"]);
    expect(vennGridRow({ values: ["12", "5", "8", "35"], universal: "ξ = 60" })).toEqual(["12", "5", "8", "35", "60"]);
    expect(normalizeVennShading({ onlyA: "#fde68a", both: "red", other: "#000000" })).toEqual({ onlyA: "#fde68a" });
  });

  it("adds the universal value as cell 0:4 and writes it back to the label", () => {
    const legacy = vennGrid({ values: ["12", "5", "8", "35"] });
    expect(legacy.cols).toBe(4);
    const grid = vennGrid({ values: ["12", "5", "8", "35"], universal: "ξ = 60" });
    expect(grid.cells[0]).toEqual(["12", "5", "8", "35", "60"]);
    const back = attrsWithGrid("buildervenn", grid.structureAttrs ?? {}, [["12", "5", "8", "35", "61"]]);
    expect(back.universal).toBe("ξ = 61");
    expect(back.values).toEqual(["12", "5", "8", "35"]);
  });
});

describe("NB-27 Venn floating lines", () => {
  const grid = vennGrid({ values: ["12", "5", "8", "35"], universal: "ξ = 60" });

  it("moves a value between lines without copying it", () => {
    let lines = [oneLine(grid), emptyLine(grid, "L2")];
    expect(lines[0].table!.cellKeys).toEqual(["0:0", "0:1", "0:2", "0:3", "0:4"]);
    lines = moveVennValue(lines, grid as any, "0:4", "L2");
    lines = moveVennValue(lines, grid as any, "0:3", "L2");
    expect(lines[0].table!.cellKeys).toEqual(["0:0", "0:1", "0:2"]);
    expect(lines[0].fillers).toEqual(["12", "5", "8"]);
    expect(lines[1].table!.cellKeys).toEqual(["0:4", "0:3"]);
    expect(lines[1].fillers).toEqual(["60", "35"]);
    const owners = lines.flatMap((l) => l.table!.cellKeys);
    expect(new Set(owners).size).toBe(owners.length);
    expect(unassignedVennKeys(lines, grid as any)).toEqual([]);
    // Moving back empties L2, which is then not saved.
    lines = moveVennValue(lines, grid as any, "0:4", "L1");
    lines = moveVennValue(lines, grid as any, "0:3", "L1");
    expect(lines[1].fillers).toEqual([]);
    expect(dropEmptyVennLines(lines).map((l) => l.lineId)).toEqual(["L1"]);
  });

  it("maps each board cell to the line that owns it and grades it", () => {
    let lines = [oneLine(grid), emptyLine(grid, "L2")];
    lines = moveVennValue(lines, grid as any, "0:1", "L2");
    const [group] = buildTableGroups(lines as any);
    expect(cellKeysForLine(group, 0)).toEqual(["0:0", "0:2", "0:3", "0:4"]);
    expect(cellKeysForLine(group, 1)).toEqual(["0:1"]);
    expect(lineIdxForCell(group, "0:1")).toBe(1);
    expect(lineIdxForCell(group, "0:4")).toBe(0);
    expect(chipsForTableLine(group, 1)).toEqual(["5"]);
    expect(isCellCorrect(group, { "0:1": "5" }, "0:1")).toBe(true);
    expect(isCellCorrect(group, { "0:1": "8" }, "0:1")).toBe(false);
  });
});

describe("NB-27 Venn rendering", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("editor shows the universal input and shades regions", () => {
    const html = renderToStaticMarkup(
      <VennBuilder attrs={{ labels: ["Tea", "Coffee"], universal: "ξ = 60", shading: { both: "#fde68a", neither: "#bfdbfe" } }}
        onChange={() => {}} selected />,
    );
    expect(html).toContain('data-venn-universal');
    // NB-29: a fixed "ξ =" label (editable in settings) plus a value cell.
    expect(html).toContain('value="ξ ="');
    expect(html).toMatch(/data-venn-universal-prefix[^>]*>ξ =</);
    expect(html).toContain(">60<");
    expect(html).toContain('data-venn-shade="both"');
    expect(html).toContain('data-venn-shade="neither"');
    expect(html).toContain("Reset shading");
  });

  it("smartboard draws the real diagram with one placeholder per value", async () => {
    const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", { pretendToBeVisual: true });
    for (const key of ["window", "document", "navigator", "Element", "HTMLElement", "Node", "MouseEvent", "PointerEvent", "getComputedStyle"] as const) {
      vi.stubGlobal(key, (dom.window as any)[key]);
    }
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const host = document.createElement("div");
    document.body.append(host);
    const root: Root = createRoot(host);
    const grid = vennGrid({ values: ["12", "5", "8", "35"], universal: "ξ = 60" });
    const [group] = buildTableGroups([oneLine(grid)] as any);
    const onFocus = vi.fn();
    await act(async () => root.render(
      <MathBuilderBoard group={group} entries={{ "0:0": "12" }} sensorCell="0:4" onFocus={onFocus} correctKeys={new Set(["0:0"])} />,
    ));
    expect(host.querySelector("[data-builder-skin='venn'] svg[data-venn-svg]")).not.toBeNull();
    expect(host.querySelectorAll("[data-builder-skin='venn'] [data-sb-cell]").length).toBe(5);
    expect(host.querySelector("[data-sb-cell='0:0']")?.getAttribute("data-correct-cell")).toBe("1");
    expect(host.querySelector("[data-sb-cell='0:4']")?.getAttribute("data-sb-sensor")).toBe("1");
    expect(host.querySelector("[data-venn-universal-slot]")?.textContent).toContain("ξ =");
    await act(async () => {
      host.querySelector<HTMLElement>("[data-sb-cell='0:2']")!.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    });
    expect(onFocus).toHaveBeenCalledWith("0:2");
    await act(async () => root.unmount());
  });
});
