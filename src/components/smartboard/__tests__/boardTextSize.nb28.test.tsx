import { renderToStaticMarkup } from "react-dom/server";
import { JSDOM } from "jsdom";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MathBuilderBoard } from "@/components/smartboard/MathBuilderBoard";
import { boardFontSize, boardFontVars, boardInkText } from "@/lib/smartboard/boardText";
import { getGrid } from "@/lib/smartboard/grid";
import { generateTableLines, gridFromObject } from "@/lib/floating/tableGrid";
import { verticalWorking } from "@/lib/lessonnotes/assets/verticalWorking";
import { buildTableGroups } from "@/lib/smartboard/tableActivity";
import type { SolutionObject } from "@/lib/floating/solutionItems";

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", { pretendToBeVisual: true });
  for (const key of ["window", "document", "navigator", "Element", "HTMLElement", "Node", "MouseEvent", "PointerEvent", "getComputedStyle"] as const) {
    vi.stubGlobal(key, (dom.window as any)[key]);
  }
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

const groupOf = (id: string, visual: string, attrs: Record<string, unknown>) => {
  const grid = gridFromObject({ objId: id, nodeType: "mathVisual", family: visual, label: id, afterLine: 0, attrs: { visual, attrs } } as unknown as SolutionObject)!;
  const lines = generateTableLines(grid, "row").map((g, i) => ({
    lineId: `l${i}`, equation: "", fillers: g.values, containers: [], arrangement: [],
    table: { objId: grid.objId, orientation: "row", cellKeys: g.cellKeys, retained: [], grid },
  }));
  return buildTableGroups(lines as any)[0];
};

describe("NB-28 one board text size", () => {
  it("publishes the board's writing size, font and weight, and follows zoom", () => {
    expect(boardFontVars(getGrid(1).FONT_PX)).toMatchObject({ "--sb-font-px": "34px" });
    expect(parseFloat(String((boardFontVars(getGrid(1.4).FONT_PX) as any)["--sb-font-px"]))).toBeCloseTo(47.6, 5);
    const small = boardFontVars(getGrid(0.7).FONT_PX, { fontStack: "Caveat", weight: 600, letterSpacing: "0.01em" }) as any;
    expect(parseFloat(small["--sb-font-px"])).toBeCloseTo(23.8, 5);
    expect(small).toMatchObject({ "--sb-ink-font": "Caveat", "--sb-ink-weight": "600" });
    expect(boardFontSize(15)).toBe("var(--sb-font-px, 15px)");
    expect(boardInkText().fontWeight).toContain("--sb-ink-weight");
  });

  it("sizes the number-base table in em of the board text, centred, unfaded", async () => {
    const solution = verticalWorking("baseAddition", { first: "1011", second: "110", base: "2" })!;
    const group = groupOf("nba", "builderVertical", { mathBuilder: "baseAddition", ...solution });
    const html = renderToStaticMarkup(<MathBuilderBoard group={group} entries={{}} sensorCell={null} onFocus={() => {}} />);
    expect(html).toContain("font-size:var(--sb-font-px, 15px)");
    expect(html).toContain("font-family:var(--sb-ink-font, inherit)");
    expect(html).toContain("font-weight:var(--sb-ink-weight, inherit)");
    expect(html).toContain("mx-auto");
    expect(html).not.toMatch(/font-mono|opacity-80|text-current\/70|text-\[\d+px\]/);
    // Every sized length is relative to the board text: no fixed px / rem.
    const lengths = [...html.matchAll(/(?:min-width|width|height|padding|border-width|border-bottom|border-top|font-size):([^;"]+)/g)].map((m) => m[1]);
    expect(lengths.length).toBeGreaterThan(0);
    for (const v of lengths) expect(v.replace(/var\(--sb-font-px, 15px\)/g, "")).not.toMatch(/\d(px|rem)\b/);
  });

  it("draws the Venn labels at exactly one board text size", async () => {
    const group = groupOf("venn", "builderVenn", { mathBuilder: "venn", labels: ["A", "B"], values: ["1", "2", "3", "4"], universal: "ξ = 9" });
    await act(async () => root.render(<MathBuilderBoard group={group} entries={{}} sensorCell={null} onFocus={() => {}} />));
    const skin = host.querySelector<HTMLElement>("[data-builder-skin='venn']")!;
    // Box is 20em wide for 400 drawing units, so 20 units = 1em.
    expect(skin.style.width).toBe("20em");
    expect(host.querySelector("[data-venn-name='A']")!.getAttribute("font-size")).toBe("20");
  });
});
