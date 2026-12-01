import { JSDOM } from "jsdom";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import McqText from "./McqText";
vi.mock("@/lib/notebook/mathRender", () => ({ renderMathInline: (text: string) => text }));
it("draws a text number line with open/closed points and each label under its tick", async () => {
  const dom = new JSDOM("<!doctype html><body></body>");
  for (const key of ["window", "document", "navigator", "HTMLElement", "Node"]) vi.stubGlobal(key, (dom.window as any)[key]);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div"), root = createRoot(host);
  try {
    const diagram = "←────●═══════════════════○────→\n    −2                   3";
    await act(async () => root.render(<McqText text={diagram} k="optionB" />));
    const svg = host.querySelector("[data-testid=mcq-number-line] svg")!;
    expect(svg).toBeTruthy();
    const tick = (label: string) => svg.querySelector(`line[data-tick="${label}"]`)!.getAttribute("x1");
    const text = (label: string) => svg.querySelector(`text[data-tick-label="${label}"]`)!.getAttribute("x");
    expect(text("−2")).toBe(tick("−2"));
    expect(text("3")).toBe(tick("3"));
    expect([...svg.querySelectorAll("circle")].map(c => [c.getAttribute("data-mark"), c.getAttribute("cx")]))
      .toEqual([["closed", tick("−2")], ["open", tick("3")]]);
  } finally { await act(async () => root.unmount()); vi.unstubAllGlobals(); }
});
