import { Editor, Node as TiptapNode } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { JSDOM } from "jsdom";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { StructureStage } from "@/components/structures/StructureStage";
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

it("shows retained bars and routes a Smart Board click to the selected answer cell", async () => {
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
    const inputs = host.querySelectorAll<HTMLInputElement>("input");
    expect(inputs[0].value).toBe("4");
    expect(inputs[0].readOnly).toBe(true);
    expect(inputs[1].value).toBe("");
    const target = host.querySelector<HTMLButtonElement>('button[data-sb-cell="1:0"]')!;
    vi.spyOn(target, "getBoundingClientRect").mockReturnValue({ height: 100, bottom: 100 } as DOMRect);
    await act(async () => {
      target.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
      target.dispatchEvent(new MouseEvent("click", { bubbles: true, clientY: 40, detail: 1 }));
    });
    expect(onCellFocus).toHaveBeenCalledWith("1:0");
    expect(onCellChange).toHaveBeenCalledExactlyOnceWith("1:0", "6");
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
    expect(host.querySelector<HTMLButtonElement>('button[data-sb-cell="1:0"]')?.textContent).toBe("□");
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
