import { Editor, Node as TiptapNode } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { JSDOM } from "jsdom";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { VerticalWorkingBuilder } from "@/components/lessonnotes/extensions/visuals/mathBuilders/VerticalWorkingBuilder";
import { divisionWorking } from "@/lib/lessonnotes/assets/divisionWorking";
import { verticalWorking } from "@/lib/lessonnotes/assets/verticalWorking";
import { StructureStage } from "@/components/structures/StructureStage";
import { PieBuilder } from "@/components/lessonnotes/extensions/visuals/mathBuilders/TreeAndPieBuilders";
import { insertAsset } from "@/lib/lessonnotes/assets/insert";
import { mathBuilderById } from "@/lib/lessonnotes/assets/mathBuilders";

let dom: { window: Window & typeof globalThis };

beforeEach(() => {
  dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", { pretendToBeVisual: true });
  for (const key of [
    "window", "document", "navigator", "HTMLElement", "HTMLButtonElement", "HTMLInputElement",
    "HTMLTextAreaElement", "Node", "MouseEvent", "getComputedStyle", "requestAnimationFrame",
    "innerHeight", "innerWidth",
  ] as const) vi.stubGlobal(key, dom.window[key]);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});

afterEach(() => {
  dom.window.close();
  vi.unstubAllGlobals();
});

it("replaces the @ command with a native editable bar chart at that exact location", () => {
  const visual = TiptapNode.create({
    name: "mathVisual", group: "inline", inline: true, atom: true,
    addAttributes: () => ({ family: { default: "" }, attrs: { default: {} } }),
    renderHTML: () => ["span"],
  });
  const editor = new Editor({ extensions: [StarterKit, visual], content: "<p>Before @mathbuilders after</p>" });
  try {
    insertAsset(editor, mathBuilderById("barChart")!, 8, 21);
    expect(editor.getJSON().content?.[0]?.content).toMatchObject([
      { type: "text", text: "Before " },
      { type: "mathVisual", attrs: { family: "builderBar", attrs: { mathBuilder: "barChart" } } },
      { type: "text", text: " after" },
    ]);
  } finally {
    editor.destroy();
  }
});

it("shows retained bars and routes a Smart Board drag to the selected answer cell", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const onCellFocus = vi.fn();
  const onCellChange = vi.fn();
  try {
    await act(async () => root.render(<StructureStage
      structureId="builderbar" structureAttrs={{ labels: ["Mon", "Tue"], values: ["4", "9"], axisMax: 10, mathBuilder: "barChart" }}
      cells={[["4"], [""]]} lockedKeys={["0:0"]} editable onCellFocus={onCellFocus} onCellChange={onCellChange}
    />));
    expect(host.querySelectorAll('input[type="number"]')).toHaveLength(0);
    const retained = host.querySelector<HTMLButtonElement>('button[data-sb-cell="0:0"]')!;
    const target = host.querySelector<HTMLButtonElement>('button[data-sb-cell="1:0"]')!;
    expect(retained.disabled).toBe(true);
    expect(retained.querySelector('span[style*="height"]')?.getAttribute("style") ?? "").toMatch(/height:\s*40%/);
    vi.spyOn(target, "getBoundingClientRect").mockReturnValue({ height: 100, bottom: 100, top: 0, left: 0, right: 40, width: 40, x: 0, y: 0, toJSON() {} } as DOMRect);
    await act(async () => {
      target.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientY: 40, button: 0, buttons: 1 }));
    });
    expect(onCellFocus).toHaveBeenCalledWith("1:0");
    expect(onCellChange).toHaveBeenCalledExactlyOnceWith("1:0", "6");
    await act(async () => {
      target.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientY: 20, button: 0, buttons: 1 }));
    });
    expect(onCellChange).toHaveBeenLastCalledWith("1:0", "8");
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});


it("renders a decimal layout and a pie without exposing unset answers", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<StructureStage
      structureId="buildervertical" structureAttrs={{
        mathBuilder: "decimalArithmetic", fractionDigits: 2, rows: [{ role: "Result", rule: true, values: ["9", "1", "5"] }],
      }}
      cells={[["9", "", ""]]} lockedKeys={["0:0"]} editable
    />));
    expect(host.textContent).toBe("9.");
    expect(host.querySelector<HTMLButtonElement>('button[data-sb-cell="0:0"]')?.disabled).toBe(true);
    expect(host.querySelector<HTMLButtonElement>('button[data-sb-cell="0:1"]')?.disabled).toBe(false);

    await act(async () => root.render(<StructureStage
      structureId="builderpie" structureAttrs={{ mathBuilder: "pieChart", labels: ["Books", "Games"], values: ["180", "180"] }}
      cells={[["180"], [""]]} lockedKeys={["0:0"]} editable
    />));
    expect(host.querySelectorAll("svg path")).toHaveLength(1);
    expect(host.textContent).toContain("Total 180° of 360°");
    expect(host.querySelectorAll('input[type="number"]')).toHaveLength(0);
    expect(host.querySelector('button[data-sb-cell="1:0"]')).toBeNull();
    const emptyKey = host.querySelector<HTMLInputElement>('input[type="range"][data-sb-cell="1:0"]')!;
    const keptKey = host.querySelector<HTMLInputElement>('input[type="range"][data-sb-cell="0:0"]')!;
    expect(emptyKey.value).toBe("0");
    expect(keptKey.value).toBe("180");
    expect(keptKey.readOnly).toBe(true);
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it("draws the selected base's headings and static numeral subscripts on the board", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const headings = () => [...host.querySelectorAll("[data-place-value]")].map((node) => node.getAttribute("data-place-value"));
  try {
    const solution = verticalWorking("verticalAddition", { first: "1011", second: "110", base: "2" })!;
    const cells = solution.rows.map((row) => row.role === "Result" ? row.values.map(() => "") : row.values);
    await act(async () => root.render(<StructureStage
      structureId="buildervertical" structureAttrs={{ mathBuilder: "verticalAddition", ...solution }} cells={cells} editable
    />));
    expect(host.querySelector(".math-builder-paper [data-place-value]")).not.toBeNull();
    expect(headings()).toEqual(["16", "8", "4", "2", "1"]);
    const target = host.querySelector('button[data-sb-cell="3:4"]');
    expect(target?.textContent).toBe("");
    expect(target?.closest("[data-working-row]")?.querySelector("[data-base-label]")?.textContent).toBe("2");

    const onChange = vi.fn();
    await act(async () => root.render(<VerticalWorkingBuilder
      attrs={{ mathBuilder: "verticalSubtraction" }} selected onChange={onChange} />));
    expect(headings()).toEqual(["1000", "100", "10", "1"]);
    expect(host.textContent).toContain("Hundreds");
    expect(host.querySelectorAll("sub")).toHaveLength(0);
    const select = host.querySelector("select")!;
    await act(async () => {
      select.value = "3";
      select.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    });
    expect(onChange).toHaveBeenCalledWith({ radix: 3 });
    await act(async () => root.render(<VerticalWorkingBuilder
      attrs={{ mathBuilder: "verticalSubtraction", radix: 3 }} selected onChange={onChange} />));
    expect(headings()).toEqual(["27", "9", "3", "1"]);
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it("renders a base-division bracket, retains the operands and hides unanswered quotient digits", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    const solution = divisionWorking("baseDivision", { divisor: "11", dividend: "1100", base: "2" })!;
    const cells = solution.rows.map((row) => row.role === "Dividend" ? row.values : row.values.map(() => ""));
    await act(async () => root.render(<StructureStage structureId="builderdivision"
      structureAttrs={{ mathBuilder: "baseDivision", ...solution }} cells={cells}
      lockedKeys={solution.givenCells} editable
    />));
    expect(host.querySelector('[data-division-layout="baseDivision"]')).not.toBeNull();
    expect(host.querySelector<HTMLButtonElement>('button[data-sb-cell="1:0"]')?.disabled).toBe(true);
    expect(host.querySelector('button[data-sb-cell="1:0"]')?.textContent).toBe("11");
    expect(host.querySelector('button[data-sb-cell="0:2"]')?.textContent).toBe("");
    expect(host.querySelectorAll("sub").length).toBeGreaterThan(1);
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it("lets a student choose the endpoint of a mapping arrow without drawing the expected arrow first", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const onCellChange = vi.fn();
  try {
    await act(async () => root.render(<StructureStage structureId="buildermapping"
      structureAttrs={{ mathBuilder: "mappingDiagram", domain: ["A"], targets: ["1", "2"], values: ["2"] }}
      cells={[[""]]} editable onCellChange={onCellChange}
    />));
    expect(host.querySelectorAll("svg line")).toHaveLength(0);
    const slot = host.querySelector('button[data-sb-cell="0:0"]')!;
    await act(async () => slot.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true })));
    const destination = [...host.querySelectorAll("button")].find((button) => button.textContent?.trim() === "2")!;
    await act(async () => destination.click());
    expect(onCellChange).toHaveBeenCalledExactlyOnceWith("0:0", "2");
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it("NB-22: number-base addition keeps the base on each number's last-digit baseline and marks the carry row", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    const solution = verticalWorking("baseAddition", { first: "1011", second: "110", base: "2" })!;
    await act(async () => root.render(<VerticalWorkingBuilder
      attrs={{ mathBuilder: "baseAddition", ...solution }} onChange={() => {}} />));

    const carry = host.querySelector('[data-working-row="Carry"]')!;
    expect(carry).not.toBeNull();
    expect(carry.className).toMatch(/text-muted-foreground/);
    expect(carry.className).toMatch(/text-\[0\.7rem\]/);
    expect([...carry.querySelectorAll("[data-carry-arrow]")].map((n) => [n.getAttribute("data-carry-arrow"), n.textContent])).toEqual([["left", "←"], ["right", "→"]]);
    expect(carry.querySelector("sub, [data-base-label]")).toBeNull();
    // The rule must not run through a base label.
    for (const role of ["First number", "Second number", "Result"]) {
      const row = host.querySelector(`[data-working-row="${role}"]`)!;
      const label = row.querySelector(":scope > [data-base-label]")!;
      expect(label.textContent).toBe("2");
      expect(label.tagName).toBe("SUB");
      expect(label.parentElement).toBe(row);
      const ruled = row.querySelector(".border-t");
      if (role === "Result") {
        expect(ruled).not.toBeNull();
        expect(ruled?.contains(label)).toBe(false);
      } else {
        expect(ruled).toBeNull();
      }
    }
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it("NB-22: base-10 vertical addition is unchanged — no carry arrows and no radix labels", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    const solution = verticalWorking("verticalAddition", { first: "47", second: "15", base: "10" })!;
    await act(async () => root.render(<VerticalWorkingBuilder
      attrs={{ mathBuilder: "verticalAddition", ...solution }} onChange={() => {}} />));
    expect(host.querySelector("[data-carry-arrow]")).toBeNull();
    expect(host.querySelector("[data-base-label]")).toBeNull();
    const carry = host.querySelector('[data-working-row="Carry"]');
    expect(carry).not.toBeNull();
    expect(carry?.className).not.toMatch(/text-muted-foreground/);
    expect(host.textContent).toContain("Tens");
    expect(host.textContent).toContain("Units");
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it("lets a student set a pie slice from the interactive key, not a typed cell", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const onChange = vi.fn();
  try {
    await act(async () => root.render(<PieBuilder board
      attrs={{ mathBuilder: "pieChart", labels: ["Books", "Games"], values: ["180", ""] }}
      onChange={onChange}
    />));
    expect(host.querySelectorAll('input[type="number"]')).toHaveLength(0);
    expect(host.querySelector('button[data-sb-cell]')).toBeNull();
    const slider = host.querySelector<HTMLInputElement>('input[type="range"][data-sb-cell="1:0"]')!;
    expect(slider?.value).toBe("0");
    expect(slider.getAttribute("aria-label")).toBe("Angle for Games");
    const svg = host.querySelector<SVGSVGElement>('svg[aria-label="Pie chart"]')!;
    vi.spyOn(svg, "getBoundingClientRect").mockReturnValue({
      width: 200, height: 200, left: 0, top: 0, right: 200, bottom: 200, x: 0, y: 0, toJSON() {},
    } as DOMRect);
    // 270° is the left of the pie — unallocated after the 180° Books slice — and
    // grows the empty Games key to 90°.
    await act(async () => {
      svg.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 12, clientY: 100 }));
    });
    expect(onChange).toHaveBeenCalledWith({ values: ["180", "90"] });
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it("keeps the teacher's histogram frequencies visible and draws only the student's density", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const onCellChange = vi.fn();
  try {
    await act(async () => root.render(<StructureStage structureId="builderstats" editable
      structureAttrs={{ mathBuilder: "histogram", labels: ["0–5", "5–15"], boundaries: [0, 5, 15],
        frequencies: [10, 30], values: ["2", "3"], axisMax: 4 }}
      cells={[[""], ["3"]]} onCellChange={onCellChange}
    />));
    expect(host.textContent).toContain("frequency 10");
    expect(host.querySelectorAll("[data-histogram-bin]")).toHaveLength(1);
    const graph = host.querySelector("svg")!;
    vi.spyOn(graph, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 440, height: 220 } as DOMRect);
    await act(async () => graph.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 100, clientY: 100, detail: 1 })));
    expect(onCellChange).toHaveBeenCalledExactlyOnceWith("0:0", "2");
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it("shows best-fit observations without drawing the answer line and supports choosing a set region", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const onCellChange = vi.fn();
  try {
    await act(async () => root.render(<StructureStage structureId="builderplot" editable
      structureAttrs={{ mathBuilder: "bestFitLine", observations: [[1, 2], [2, 4], [3, 6]], values: ["(1, 2)", "(3, 6)"] }}
      cells={[[""], [""]]}
    />));
    expect(host.querySelectorAll("[data-observed-point]")).toHaveLength(3);
    expect(host.querySelectorAll("[data-plot-segment]")).toHaveLength(0);
    await act(async () => root.render(<StructureStage structureId="builderclassification" editable
      structureAttrs={{ mathBuilder: "setRelationship", relation: "subset", groups: ["A", "B only", "Outside"],
        labels: ["2", "4"], values: ["A", "B only"] }}
      cells={[[""], [""]]} onCellChange={onCellChange}
    />));
    expect(host.textContent).not.toContain("A2");
    const item = host.querySelector<HTMLButtonElement>('button[data-sb-cell="0:0"]')!;
    await act(async () => item.click());
    const region = [...host.querySelectorAll("button")].find(button => button.textContent?.trim() === "A□")!;
    await act(async () => region.click());
    expect(onCellChange).toHaveBeenCalledExactlyOnceWith("0:0", "A");
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it("plots an entered point without revealing the missing point or connecting across its gap", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const onCellChange = vi.fn();
  try {
    await act(async () => root.render(<StructureStage structureId="builderplot" editable
      structureAttrs={{ mathBuilder: "lineGraph", values: ["(1, 2)", "(5, 5)", "(9, 7)"], xRange: [0, 10], yRange: [0, 10] }}
      cells={[["(1, 2)"], [""], ["(9, 7)"]]} lockedKeys={["0:0", "2:0"]} onCellChange={onCellChange}
    />));
    expect(host.querySelectorAll("[data-plot-point]")).toHaveLength(2);
    expect(host.querySelectorAll("[data-plot-segment]")).toHaveLength(0);
    const graph = host.querySelector("svg")!;
    vi.spyOn(graph, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 440, height: 260 } as DOMRect);
    await act(async () => graph.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 239, clientY: 119, detail: 1 })));
    expect(onCellChange).toHaveBeenCalledExactlyOnceWith("1:0", "(5, 5)");
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
