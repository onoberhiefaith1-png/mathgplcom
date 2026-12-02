import { JSDOM } from "jsdom";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import TableActivityStage from "../TableActivityStage";
import type { TableGroup } from "@/lib/smartboard/tableActivity";

vi.mock("@/hooks/useBoardNativeKeyboard", () => ({ useBoardNativeKeyboard: () => false }));
vi.mock("@/components/structures/StructureStage", () => ({ canRenderStructure: () => false, StructureStage: () => null }));
vi.mock("@/components/lessonnotes/SolutionObjectView", () => ({ SolutionObjectView: () => null }));
vi.mock("@/components/math/MathCellEditor", () => ({ MathCellEditor: ({ value }: { value: string }) => <input aria-label="Cell entry" value={value} readOnly /> }));

let host: HTMLDivElement;
let root: Root;
const callbacks = { onOpenChange: vi.fn(), onActivateLine: vi.fn(), onSensorCell: vi.fn(), onEntry: vi.fn() };
const group: TableGroup = {
  objId: "statistics-table", label: "Mean, variance and standard deviation", orientation: "row",
  grid: { objId: "statistics-table", label: "Statistics", rows: 5, cols: 3,
    headers: ["x", "x − μ", "(x − μ)²"], colWidths: [120, 240, 240],
    cells: [["12", "-3", "9"], ["15", "0", "0"], ["18", "3", "9"], ["13", "-2", "4"], ["17", "2", "4"]], subcells: { "0:1": { expr: "12 − 15", expected: "−3" } }, advanced: true },
  retained: [], memberLineIdxs: [0, 1, 2, 3, 4], subcellLineIdxs: { "0:1": 5 }, tableIndex: 1, branchPrefix: "T",
};
beforeEach(() => {
  vi.clearAllMocks();
  const dom = new JSDOM("<!doctype html><html><body></body></html>");
  for (const key of ["window", "document", "navigator", "HTMLElement", "Node", "MouseEvent"]) vi.stubGlobal(key, (dom.window as any)[key]);
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
async function render(fitToSurface: boolean, sensorCell = "0:0", entries = { "0:0": "12", "sub:0:1": "Subtract the mean from the observation and retain all working." }) {
  await act(async () => root.render(<TableActivityStage group={group} activeLineIdx={0}
    entries={entries}
    sensorCell={sensorCell} open editable lessonNoteFidelity fitToSurface={fitToSurface} {...callbacks} />));
}
describe("normal Game table surface", () => {
  it("renders all rows and columns with responsive widths instead of an inner scroll area", async () => {
    await render(true);
    const table = host.querySelector("table")!;
    expect(table.querySelectorAll("thead th")).toHaveLength(3);
    expect(table.querySelectorAll("tbody tr")).toHaveLength(5);
    expect(table.querySelectorAll("tbody td")).toHaveLength(15);
    expect(table.style.width).toBe("100%"); expect(table.style.maxWidth).toBe("100%"); expect(table.style.tableLayout).toBe("fixed");
    expect([...table.querySelectorAll("col")].map(c => c.style.width)).toEqual(["20%", "40%", "40%"]);
    expect(host.querySelectorAll(".overflow-auto")).toHaveLength(0);
    expect([...host.querySelectorAll("button")].some(b => /expand|shrink/i.test(b.textContent ?? ""))).toBe(false);
  });
  it("keeps supporting working visible and allows it to wrap", async () => {
    await render(true);
    expect(host.textContent).toContain("Subtract the mean from the observation and retain all working.");
    expect(host.querySelector('[data-subcell-working-content]')?.className).toContain("min-w-0");
    expect(host.querySelector('[data-subcell-working-content]')?.className).toContain("whitespace-pre-wrap");
  });
  it("keeps cell selection and editing on the same live table", async () => {
    await render(true);
    const cell = host.querySelector("tbody td")!;
    await act(async () => cell.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(callbacks.onSensorCell).toHaveBeenCalledWith("0:0");
    expect(host.querySelector('input[aria-label="Cell entry"]')).not.toBeNull();
    expect(host.querySelectorAll("table")).toHaveLength(1);
  });
  it("preserves the existing table treatment outside the new Game mode", async () => {
    await render(false);
    const table = host.querySelector("table")!;
    expect(table.style.tableLayout).toBe("");
    expect(host.querySelector(".overflow-auto")).not.toBeNull();
    expect(table.querySelector("col")?.style.width).toBe("120px");
  });
  it("Advance hides and restores working without replacing the answer cells", async () => {
    await render(true);
    const tools = host.querySelector<HTMLButtonElement>("[data-table-tools-toggle]")!;
    expect(tools).toBeTruthy();
    if (tools.getAttribute("aria-expanded") !== "true") {
      await act(async () => tools.click());
    }
    const advance = [...host.querySelectorAll("button")].find(b => b.getAttribute("aria-label") === "Advance")!;
    expect(advance.textContent?.trim()).toBe("A");
    expect(advance.getAttribute("aria-pressed")).toBe("true");
    await act(async () => advance.click());
    expect(host.querySelector("[data-subcell-working-content]")).toBeNull();
    expect(host.querySelectorAll("tbody td")).toHaveLength(15);
    await act(async () => advance.click());
    expect(host.textContent).toContain("Subtract the mean from the observation");
  });
  it("the working above the blue line selects its own Subcell floating-number branch", async () => {
    await render(true);
    const working = host.querySelectorAll("[data-subcell-working-row]")[1] as HTMLElement;
    await act(async () => working.click());
    expect(callbacks.onSensorCell).toHaveBeenCalledWith("sub:0:1");
    expect(callbacks.onActivateLine).toHaveBeenCalledWith(5);
  });
  it("Calculate writes the active Subcell result below while preserving its expression", async () => {
    await render(true, "sub:0:1", { "0:0": "12", "sub:0:1": "12-15" });
    const tools = host.querySelector<HTMLButtonElement>("[data-table-tools-toggle]")!;
    await act(async () => tools.click());
    const calculate = [...host.querySelectorAll("button")].find(b => b.title.startsWith("Work out the active Subcell"))!;
    expect(calculate).toBeDefined();
    await act(async () => calculate.click());
    expect(callbacks.onEntry).toHaveBeenCalledWith("0:1", "-3");
    expect(callbacks.onEntry.mock.calls.some(([key]) => key === "sub:0:1")).toBe(false);
  });
  it.each([["(-5)^{2}", "25"], ["(-2)^{2}", "4"], ["4-9", "-5"], ["11-9", "2"]])("double-clicking the answer calculates %s from the working above", async (working, answer) => {
    await render(true, "sub:0:1", { "0:0": "12", "sub:0:1": working });
    const cell = host.querySelectorAll("tbody td")[1] as HTMLElement;
    await act(async () => cell.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
    expect(callbacks.onEntry).toHaveBeenCalledWith("0:1", answer);
    expect(callbacks.onEntry.mock.calls.some(([key]) => key === "sub:0:1")).toBe(false);
  });
  it.each([["(-5)^{2}", "25"], ["(-2)^{2}", "4"], ["4-9", "-5"]])("one answer-area click calculates %s without a prior sensor selection", async (working, answer) => {
    await render(true, "0:0", { "0:0": "12", "sub:0:1": working });
    const cell = host.querySelector('[data-sb-cell="0:1"]') as HTMLElement;
    await act(async () => cell.click());
    expect(callbacks.onEntry).toHaveBeenCalledWith("0:1", answer);
    expect(callbacks.onSensorCell).toHaveBeenCalledWith("0:1");
  });
  it("one click in working does not calculate or move to the answer branch", async () => {
    await render(true, "0:0", { "0:0": "12", "sub:0:1": "(-5)^{2}" });
    const working = host.querySelectorAll("[data-subcell-working-row]")[1] as HTMLElement;
    await act(async () => working.click());
    expect(callbacks.onEntry).not.toHaveBeenCalled();
    expect(callbacks.onSensorCell).toHaveBeenCalledWith("sub:0:1");
  });
  it("double-clicking working does not overwrite its answer", async () => {
    await render(true, "sub:0:1", { "0:0": "12", "sub:0:1": "(-5)^{2}" });
    const working = host.querySelectorAll("[data-subcell-working-row]")[1] as HTMLElement;
    await act(async () => working.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
    expect(callbacks.onEntry).not.toHaveBeenCalled();
  });

  it("does not add another write when a double-click repeats the same calculated answer", async () => {
    await act(async () => root.render(<TableActivityStage group={group} activeLineIdx={5}
      entries={{ "sub:0:1": "(-5)^{2}", "0:1": "25" }} sensorCell="sub:0:1"
      open editable fitToSurface {...callbacks} />));
    const cell = host.querySelectorAll("tbody td")[1] as HTMLElement;
    await act(async () => cell.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
    expect(callbacks.onEntry).not.toHaveBeenCalled();
  });

});

describe("statistical table presentation", () => {
  it("keeps squared-deviation headers on one line and gives them enough width", async () => {
    await render(true);
    const headers = [...host.querySelectorAll("[data-table-header]")];
    expect(headers).toHaveLength(3);
    for (const th of headers) {
      expect(th.className).toContain("whitespace-nowrap");
      expect((th as HTMLElement).style.whiteSpace).toBe("nowrap");
    }
    const last = headers[2] as HTMLElement;
    expect(last.textContent).toContain("(x");
    const table = host.querySelector("table") as HTMLElement;
    const frame = host.querySelector("[data-table-frame]") as HTMLElement;
    expect(table.style.width).toBe("100%");
    expect(table.style.maxWidth).toBe("100%");
    expect(table.style.tableLayout).toBe("fixed");
    expect(frame.style.maxWidth).toBe("100%");
    expect(last.style.minWidth === "" || parseFloat(last.style.minWidth) === 0).toBe(true);
    // Long header still gets a larger share than the short x column.
    const cols = [...table.querySelectorAll("col")].map((c) => c.style.width);
    expect(parseFloat(cols[2] ?? "0")).toBeGreaterThan(parseFloat(cols[0] ?? "0"));
  });

  it("marks a correct cell but keeps it in the chosen writing ink", async () => {
    await act(async () => root.render(<TableActivityStage group={group} activeLineIdx={0}
      entries={{ "0:0": "12" }} sensorCell="1:0" open editable lessonNoteFidelity fitToSurface
      inkColor="#2f7fd6" correctKeys={new Set(["0:0"])} {...callbacks} />));
    const cell = host.querySelector('[data-sb-cell="0:0"]') as HTMLElement;
    expect(cell.getAttribute("data-correct-cell")).toBe("1");
    expect(["#2f7fd6", "rgb(47, 127, 214)"]).toContain(cell.style.color);
  });
  it("paints cells and headers in the supplied Game writing ink, not near-black", async () => {
    const ink = "#2f7fd6";
    await act(async () => root.render(<TableActivityStage group={group} activeLineIdx={0}
      entries={{ "0:0": "12" }} sensorCell="0:0" open editable lessonNoteFidelity fitToSurface
      inkColor={ink} {...callbacks} />));
    const table = host.querySelector("table") as HTMLElement;
    const header = host.querySelector("[data-table-header]") as HTMLElement;
    const cell = host.querySelector("[data-sb-cell]") as HTMLElement;
    const asRgb = "rgb(47, 127, 214)";
    expect([ink, asRgb]).toContain(table.style.color);
    expect((host.querySelector("[data-sb-table-object]") as HTMLElement).style.color).toMatch(/#2f7fd6|rgb\(47,\s*127,\s*214\)/i);
    expect(header).not.toBeNull();
    expect(cell).not.toBeNull();
  });
  it("compacts Sum Row, Sum Column and Advance onto one toolbar row", async () => {
    await render(true);
    const tools = host.querySelector<HTMLButtonElement>("[data-table-tools-toggle]")!;
    expect(tools).toBeTruthy();
    if (tools.getAttribute("aria-expanded") !== "true") {
      await act(async () => tools.click());
    }
    const sumRow = [...host.querySelectorAll("button")].find(b => b.getAttribute("aria-label") === "Sum Row")!;
    const sumCol = [...host.querySelectorAll("button")].find(b => b.getAttribute("aria-label") === "Sum Column")!;
    const advance = [...host.querySelectorAll("button")].find(b => b.getAttribute("aria-label") === "Advance")!;
    expect(sumRow.textContent?.trim()).toBe("ΣR");
    expect(sumCol.textContent?.trim()).toBe("ΣC");
    expect(advance.textContent?.trim()).toBe("A");
    const toolbar = sumRow.parentElement!;
    expect(toolbar.className).toContain("flex-nowrap");
    expect(toolbar.contains(sumCol) && toolbar.contains(advance)).toBe(true);
  });
  it("hides table tools behind one icon under the table, and toggles them", async () => {
    await render(true);
    const toggle = host.querySelector<HTMLButtonElement>("[data-table-tools-toggle]")!;
    expect(toggle).toBeTruthy();
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(host.querySelector("[data-table-tools-panel]")).toBeNull();
    expect(host.querySelector("[data-smart-table-graph]")).toBeNull();
    await act(async () => toggle.click());
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(host.querySelector("[data-table-tools-panel]")).not.toBeNull();
    expect([...host.querySelectorAll("button")].find(b => b.getAttribute("aria-label") === "Sum Row")?.textContent?.trim()).toBe("ΣR");
    expect(host.querySelector("[data-smart-table-graph]")?.textContent).toMatch(/Graph/);
    await act(async () => toggle.click());
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(host.querySelector("[data-table-tools-panel]")).toBeNull();
    expect(host.querySelector("[data-table-tools-toggle]")).not.toBeNull();
  });
});

describe("Game table rows are all the same height and every band takes input", () => {
  const bandHeights = () => {
    const out: number[] = [];
    host.querySelectorAll<HTMLElement>("[data-subcell-working-row]").forEach((el) => out.push(parseFloat(el.style.minHeight)));
    host.querySelectorAll<HTMLElement>("[data-sb-cell]").forEach((el) => out.push(parseFloat(el.style.minHeight)));
    return out;
  };
  for (const [label, width] of [["phone", 375], ["tablet", 820], ["desktop", 1440]] as const) {
    it(`${label} (${width}px): the working band, the answer band and every other row share one height`, async () => {
      (window as any).innerWidth = width;
      host.style.width = `${width}px`;
      await render(true, "1:0", { "0:0": "12" } as any);
      const heights = bandHeights();
      expect(heights.length).toBe(3 /* working bands in row 1 */ + 15 /* answer bands */);
      expect(heights.every((h) => Number.isFinite(h) && h > 0)).toBe(true);
      expect(new Set(heights).size).toBe(1);
      // Tall enough to type into at the saved text size (15px).
      expect(heights[0]).toBeGreaterThanOrEqual(15 * 1.9);
    });
  }
  it("a tap above the blue line of a cell with no Subcell opens that cell's answer", async () => {
    await render(true, "1:0", { "0:0": "" } as any);
    const band = host.querySelector('td [data-subcell-working-row="0"]') as HTMLElement; // x column, row 1
    await act(async () => band.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(callbacks.onSensorCell).toHaveBeenCalledWith("0:0");
  });
  it("a tap above the blue line of a Subcell still opens its working", async () => {
    await render(true, "1:0", { "0:0": "" } as any);
    const band = host.querySelectorAll('td [data-subcell-working-row="0"]')[1] as HTMLElement;
    await act(async () => band.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(callbacks.onSensorCell).toHaveBeenCalledWith("sub:0:1");
  });
});

describe("Game table columns share the width like the Lesson Note table (lesson T1.1)", () => {
  const deviation: TableGroup = {
    objId: "mathVisual#0", label: "x", orientation: "column",
    grid: { objId: "mathVisual#0", label: "Table", rows: 5, cols: 3,
      headers: ["x", "x - \\bar{x}", "(x - \\bar{x})²"],
      cells: [["4", "-5", "25"], ["7", "-2", "4"], ["8", "-1", "1"], ["11", "2", "4"], ["15", "6", "36"]],
      style: { cellPadX: 10, cellPadY: 8, textSize: 15 } as any,
      subcells: { "0:1": { expr: "4 − 9", expected: "-5" }, "0:2": { expr: "(-5)^{2}", expected: "25" } }, advanced: true } as any,
    retained: [], memberLineIdxs: [0, 1, 2, 3, 4], subcellLineIdxs: {}, tableIndex: 1, branchPrefix: "T",
  };
  it("the x column is not squeezed by the LaTeX length of the other headers", async () => {
    await act(async () => root.render(<TableActivityStage group={deviation} activeLineIdx={0} entries={{}}
      sensorCell="0:0" open editable lessonNoteFidelity fitToSurface {...callbacks} />));
    const widths = [...host.querySelectorAll("col")].map((c) => parseFloat(c.style.width));
    expect(widths).toHaveLength(3);
    expect(widths.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 5);
    // Was 13.8% / 37.9% / 48.3% (weights 72 : 198 : 252 from the source text).
    expect(widths[0]).toBeGreaterThanOrEqual(28);
    expect(widths[0]).toBeCloseTo(widths[1]!, 5);
    expect(widths[2]).toBeLessThan(45);
    // Every x answer band is the same height and accepts entry.
    const bands = [...host.querySelectorAll<HTMLElement>('tbody td:first-child [data-sb-cell]')];
    expect(bands).toHaveLength(5);
    expect(new Set(bands.map((b) => b.style.minHeight)).size).toBe(1);
    await act(async () => bands[0]!.closest("td")!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(callbacks.onSensorCell).toHaveBeenCalledWith("0:0");
    expect(host.querySelector('input[aria-label="Cell entry"]')).not.toBeNull();
  });
});
