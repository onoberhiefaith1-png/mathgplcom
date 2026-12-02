// NB-29: the universal set reaches every surface, partly highlighted lines
// keep their label as the note, and a diagram sits in write-up order.
import { JSDOM } from "jsdom";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { gridFromObject, type TableGrid } from "@/lib/floating/tableGrid";
import { adoptNewVennValues, vennValueKeys } from "@/lib/floating/vennLines";
import { parseVennUniversal, vennGridRow, withVennUniversalValue } from "@/lib/lessonnotes/assets/vennWorking";
import { refreshDiagramCopy, refreshHighlightDiagrams, refreshTableSnapshot } from "@/lib/floating/diagramSource";
import { renderSegmentBody } from "@/lib/lessonnotes/lessonOutline";
import { orderedHighlights, recomputeNotebooks } from "@/pages/FloatingPreparationPage";
import { compileAuthoredFloatingLines } from "@/lib/lessonnotes/authoredFloatingLines";
import { tokenizerFor } from "@/lib/notebook/mathTokens";
import { tableBoardAnchorRow, tableWriteUpRows } from "@/lib/smartboard/tableBoardAnchor";
import { buildTableGroups } from "@/lib/smartboard/tableActivity";
import type { FloatingLine } from "@/lib/lessonnotes/floatingCompile";
import type { SolutionObject } from "@/lib/floating/solutionItems";
import { MathBuilderBoard } from "@/components/smartboard/MathBuilderBoard";
import { VennBuilder } from "@/components/lessonnotes/extensions/visuals/mathBuilders/MathBuilderVisuals";
import TableActivityStage from "@/components/smartboard/TableActivityStage";

const vennObject = (attrs: Record<string, unknown>, afterLine = 1): SolutionObject => ({
  objId: "mathVisual#0",
  nodeType: "mathVisual",
  family: "table",
  label: "Two-set Venn diagram",
  afterLine,
  attrs: { visual: "builderVenn", attrs: { mathBuilder: "venn", labels: ["French", "Arabic"], values: ["23", "12", "16", "x"], ...attrs } },
}) as unknown as SolutionObject;
const vennGrid = (attrs: Record<string, unknown>): TableGrid => gridFromObject(vennObject(attrs))!;
const lineFor = (grid: TableGrid, keys = vennValueKeys(grid as any)): FloatingLine => {
  const fillers = keys.map((k) => grid.cells[0][Number(k.split(":")[1])]);
  return {
    lineId: "LV", equation: fillers.join("  "), fillers, containers: [], arrangement: fillers.map((_, i) => i),
    table: { objId: grid.objId, orientation: "row", cellKeys: keys, retained: [], manual: false, grid: grid as any },
  };
};

describe("NB-29 universal set", () => {
  it("a bare ξ is a placeable universal with the value left blank", () => {
    expect(parseVennUniversal("ξ")).toMatchObject({ prefix: "ξ =", value: "", placeable: true });
    expect(vennGridRow({ values: ["23", "12", "16", "x"], universal: "ξ" })).toEqual(["23", "12", "16", "x", ""]);
    expect(withVennUniversalValue("ξ", "60")).toBe("ξ = 60");
    expect(withVennUniversalValue("", "60")).toBe("ξ = 60");
  });

  it("a highlighted Venn copy is redrawn from the lesson note (ξ typed later)", () => {
    const copy = vennObject({ universal: "" }, 1);
    const source = vennObject({ universal: "ξ = 60" }, 2);
    const fresh = refreshDiagramCopy(copy, [source]);
    expect(fresh.attrs.attrs.universal).toBe("ξ = 60");
    expect(fresh.afterLine).toBe(2);
    expect(fresh.objId).toBe(copy.objId);
    const [h] = refreshHighlightDiagrams([{ object: copy, uid: "uv" }], [source]);
    expect((h.object as SolutionObject).attrs.attrs.universal).toBe("ξ = 60");
    // Unchanged copies keep their identity (no needless re-save).
    expect(refreshDiagramCopy(source, [source])).toBe(source);
  });

  it("the Floating Numbers page adopts the new ξ value into the diagram's first line", () => {
    const old = vennGrid({ universal: "" });
    const fresh = vennGrid({ universal: "ξ = 60" });
    const saved = { ...lineFor(old), table: { ...lineFor(old).table!, grid: fresh as any } };
    const [line] = adoptNewVennValues([saved], fresh as any);
    expect(line.table?.cellKeys).toEqual(["0:0", "0:1", "0:2", "0:3", "0:4"]);
    expect(line.fillers).toEqual(["23", "12", "16", "x", "60"]);
    expect(adoptNewVennValues([line], fresh as any)[0]).toBe(line);
  });

  it("the board snapshot takes the note's ξ label but keeps its generated cells", () => {
    const old = vennGrid({ universal: "" });
    const table = lineFor(old).table!;
    const next = refreshTableSnapshot(table, [vennObject({ universal: "ξ = 60" })]);
    expect((next.grid as any).structureAttrs.universal).toBe("ξ = 60");
    expect((next.grid as any).cells).toEqual(old.cells);
  });

  it("editor: fixed ξ label and a value cell, easy to fill", () => {
    const html = renderToStaticMarkup(<VennBuilder attrs={{ labels: ["French", "Arabic"] }} onChange={() => {}} selected />);
    expect(html).toMatch(/data-venn-universal-prefix[^>]*>ξ =</);
    expect(html).toContain('aria-label="Universal set value"');
    expect(html).toContain("Universal set label");
    const changes: Record<string, unknown>[] = [];
    renderToStaticMarkup(<VennBuilder attrs={{ universal: "ξ" }} onChange={(p) => changes.push(p)} />);
    expect(changes).toEqual([]);
  });
});

describe("NB-29 board Venn", () => {
  afterEach(() => vi.unstubAllGlobals());
  const mount = async (node: React.ReactElement) => {
    const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", { pretendToBeVisual: true });
    for (const key of ["window", "document", "navigator", "Element", "HTMLElement", "Node", "MouseEvent", "PointerEvent", "getComputedStyle"] as const) {
      vi.stubGlobal(key, (dom.window as any)[key]);
    }
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const host = document.createElement("div");
    document.body.append(host);
    const root: Root = createRoot(host);
    await act(async () => root.render(node));
    return { host, root };
  };

  it("shows ξ and an empty placeholder when the universal value is blank", async () => {
    const grid = vennGrid({ universal: "" });
    const [group] = buildTableGroups([lineFor(grid)] as any);
    const { host, root } = await mount(<MathBuilderBoard group={group} entries={{}} sensorCell={null} onFocus={() => {}} />);
    const slot = host.querySelector("[data-venn-universal-slot]");
    expect(slot?.textContent).toContain("ξ =");
    expect(slot?.hasAttribute("data-venn-universal-blank")).toBe(true);
    await act(async () => root.unmount());
  });

  it("a bare ξ gives a real universal cell on the board", async () => {
    const grid = vennGrid({ universal: "ξ" });
    const [group] = buildTableGroups([lineFor(grid)] as any);
    const { host, root } = await mount(<MathBuilderBoard group={group} entries={{}} sensorCell={null} onFocus={() => {}} />);
    expect(host.querySelector("[data-venn-universal-slot] [data-sb-cell='0:4']")).not.toBeNull();
    await act(async () => root.unmount());
  });

  it("an open Math Builder on the smartboard has no header over the line above", () => {
    const grid = vennGrid({ universal: "ξ = 60" });
    const [group] = buildTableGroups([lineFor(grid)] as any);
    const html = renderToStaticMarkup(
      <TableActivityStage group={group} activeLineIdx={0} entries={{}} sensorCell={null} open editable
        onOpenChange={() => {}} onActivateLine={() => {}} onSensorCell={() => {}} onEntry={() => {}} />,
    );
    expect(html).not.toContain("Two-set Venn diagram</span>");
    expect(html).toContain("data-builder-skin=\"venn\"");
  });
});

describe("NB-29 notes and placement", () => {
  const tok = tokenizerFor(2);
  it("a partly highlighted line keeps its label as the note", () => {
    const lines = ["Total number of students = 60", "French = 35", "Arabic = 28", "n(ξ) = 60", "Both = 12"];
    const hl = (line: number, from: number, groupId: number) => ({
      uid: `u${groupId}`, groupId, tokVer: 2 as const,
      tokens: tok(lines[line]).map((_, t) => ({ line, tok: t })).filter((t) => t.tok >= from),
      payload: tok(lines[line]).slice(from).join(" "),
    });
    const out = recomputeNotebooks([hl(0, 4, 1), hl(1, 1, 2), hl(2, 1, 3), hl(3, 1, 4), hl(4, 1, 5)] as any, lines);
    const nb = Object.fromEntries(out.map((h: any) => [h.uid, h.precedingNotebook]));
    expect(nb.hl_leading_note).toBe("Total number of students");
    expect(nb.u1).toBe("French");
    expect(nb.u2).toBe("Arabic");
    expect(nb.u3).toBe(""); // "n(ξ)" is notation, not a note
    expect(nb.u4).toBe("Both");
  });

  it("an object after Shift+Enter lines is placed after those lines", () => {
    const text = (t: string) => ({ type: "text", text: t });
    const body = renderSegmentBody([
      { type: "paragraph", content: [text("Total = 60"), { type: "hardBreak" }, text("French = 35")] },
      { type: "mathVisual", attrs: { visual: "builderVenn", attrs: { mathBuilder: "venn" } } },
      { type: "paragraph", content: [text("Arabic = 28")] },
    ] as any, true);
    expect(body.text.split("\n")).toEqual(["Total = 60", "French = 35", "Arabic = 28"]);
    expect(body.objects[0].afterLine).toBe(2);
  });

  it("the table anchors under the solved line before it, ignoring later work", () => {
    const ink: Record<number, any[]> = {
      10: [{ sbNote: "lead" }], // leading note (untagged line)
      11: [{ sbOwner: 1 }], // "= 60"
      12: [{ sbNoteLine: 1 }], // its note
      20: [{ sbOwner: 3 }], // a later line written earlier
    };
    const rows = tableWriteUpRows({ ink, owners: {}, noteRows: [10, 12], start: 10, end: 40, beforeLine: 2, hasInk: (r) => r.length > 0 });
    expect(rows).toEqual([10, 11, 12]);
    expect(tableBoardAnchorRow(10, rows)).toBe(13);
  });

  it("prose written after the diagram is shown after the diagram", () => {
    const lines = ["Total = 60", "French only = 23", "French = 35", "Arabic = 28"];
    const hl = (line: number, uid: string) => {
      const toks = tok(lines[line]);
      const from = toks.indexOf("=");
      return { uid, groupId: line + 1, tokVer: 2, tokens: toks.map((_, t) => ({ line, tok: t })).filter((t) => t.tok >= from), payload: toks.slice(from).join(" ") };
    };
    const venn = vennObject({ universal: "ξ = 60" }, 2);
    const ordered: any[] = orderedHighlights([hl(0, "a"), hl(1, "b"), { uid: "v", groupId: 9, tokens: [], payload: "[Venn]", object: venn } as any, hl(2, "c"), hl(3, "d")] as any, lines, [venn]);
    expect(ordered.map((h) => [h.uid, h.precedingNotebook])).toEqual([
      ["hl_leading_note", "Total"], ["a", "French only"], ["b", ""], ["v", "French"], ["c", "Arabic"], ["d", ""],
    ]);
    const grid = gridFromObject(venn)!;
    const tableLine = { ...lineFor(grid), lineId: "LV" };
    const out = compileAuthoredFloatingLines({ lines: [tableLine as any], highlights: ordered, questionId: "q" });
    const seq = out.map((l: any) => l.table ? "TABLE" : l.notebookOnly ? `note:${l.notebook}` : `${l.equation}|${l.notebook ?? ""}`);
    expect(seq).toEqual(["note:Total", "= 60|French only", "= 23|", "TABLE", "note:French", "= 35|Arabic", "= 28|"]);
  });
});
