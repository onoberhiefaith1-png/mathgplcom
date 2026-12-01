// NB-21: a number-line option drew TWICE in Practice — its text form, small
// and thin, above the bold drawing. Root cause: the lesson-note reader is
// read-only but still has a selection (at the document's start), and the
// number-line extension revealed the source text whenever the selection sat
// inside it — "the teacher is editing it". An option's number line is the
// first block of its own little document, so every option showed both.
// A read-only reader now never reveals the source; the editor still does.
import { act, type ReactElement } from "react";
import { JSDOM } from "jsdom";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { Schema } from "@tiptap/pm/model";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { aiTextToNodes } from "@/lib/lessonnotes/aiToNodes";
import { extractLessonMcqs } from "@/lib/academia/mcq/extractLessonMcqs";
import { buildNumberLineDecorations } from "@/components/lessonnotes/extensions/NumberLineArt";

const AI = [
  "Question 1", "Represent -2 ≤ x < 3 on a number line.",
  "A.", "←────●═══════════════○────→", "    −2              3",
  "B.", "←────○═══════════════●────→", "    −2              3",
  "C.", "←────●═══════════════●────→", "    −2              3",
  "D.", "←────○═══════════════○────→", "    −2              3",
  "Correct Answer: A",
].join("\n");

/** jsdom + React root (same pattern as the lesson-note component tests). */
const setupDom = () => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { pretendToBeVisual: true });
  for (const key of ["window", "document", "navigator", "HTMLElement", "Element", "Event", "Node", "MouseEvent", "KeyboardEvent", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"]) {
    const value = (dom.window as any)[key];
    if (value !== undefined) vi.stubGlobal(key, typeof value === "function" && /^[a-z]/.test(key) ? value.bind(dom.window) : value);
  }
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  return {
    host,
    render: async (el: ReactElement) => { await act(async () => root.render(el)); },
    cleanup: async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); },
  };
};


/** Number lines a student can see: drawings, and any source text not hidden. */
const visible = (host: HTMLElement) => ({
  drawings: host.querySelectorAll(".lesson-number-line svg, [data-testid=mcq-number-line] svg").length,
  sourceText: [...host.querySelectorAll("pre, .lesson-number-line-editing, .lesson-number-line-source")]
    .filter((el) => (el as HTMLElement).style.display !== "none").length,
});

describe("NB-21: exactly one number line per MCQ option", () => {
  const mount = async (props: { text: string; nodes?: unknown[] | null; k: string }) => {
    const dom = setupDom();
    const memory = new Map<string, string>();
    const storage = { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => { memory.set(k, String(v)); },
      removeItem: (k: string) => { memory.delete(k); }, clear: () => memory.clear(), key: () => null, length: 0 };
    Object.defineProperty(window, "localStorage", { value: storage, configurable: true });
    vi.stubGlobal("localStorage", storage);
    vi.stubGlobal("innerHeight", 900);
    vi.stubGlobal("innerWidth", 1200);
    (document as any).elementFromPoint = () => null;
    const { default: McqText } = await import("@/components/academia/mcq/McqText");
    await import("@/components/lessonnotes/NoteReader");
    await dom.render(<McqText {...props} />);
    // The reader is lazy: wait until it has drawn (or there is nothing to draw).
    for (let i = 0; i < 60 && props.nodes && !dom.host.querySelector(".lesson-doc"); i++) {
      await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    }
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    return { host: dom.host, done: dom.cleanup };
  };

  const [q] = extractLessonMcqs({ type: "doc", content: aiTextToNodes(AI) }).questions;

  it("the options carry their lesson-note number line", () => {
    expect(q.options.map((o) => o.label)).toEqual(["A", "B", "C", "D"]);
    expect(q.options.map((o) => (o.nodes ?? []).map((n: any) => n.type))).toEqual([["codeBlock"], ["codeBlock"], ["codeBlock"], ["codeBlock"]]);
  });

  for (const label of ["A", "B", "C", "D"]) {
    it(`option ${label}: only the bold drawing, no text copy above it`, async () => {
      const o = q.options.find((x) => x.label === label)!;
      const { host, done } = await mount({ text: o.text, nodes: o.nodes, k: label });
      try {
        expect(host.querySelector("[data-testid=mcq-rich] .lesson-doc")).toBeTruthy();
        expect(visible(host)).toEqual({ drawings: 1, sourceText: 0 });
        // The kept drawing is the standard one: circles at −2 and 3.
        const svg = host.querySelector(".lesson-number-line svg")!;
        expect([...svg.querySelectorAll("circle")].length).toBe(2);
        expect(svg.textContent).toContain("−2");
        expect(svg.textContent).toContain("3");
      } finally { await done(); }
    }, 20_000);
  }

  it("a stem that opens with a number line draws it once too", async () => {
    const nodes = [{ type: "codeBlock", content: [{ type: "text", text: "←────●════════○────→\n    −2        3" }] }, { type: "paragraph", content: [{ type: "text", text: "Which inequality is shown?" }] }];
    const { host, done } = await mount({ text: "", nodes, k: "stem" });
    try { expect(visible(host)).toEqual({ drawings: 1, sourceText: 0 }); } finally { await done(); }
  }, 20_000);

  it("plain-text options (no nodes) still draw one number line", async () => {
    const { host, done } = await mount({ text: "←────●════════○────→\n    −2        3", k: "plain" });
    try { expect(visible(host)).toEqual({ drawings: 1, sourceText: 0 }); } finally { await done(); }
  }, 20_000);
});

describe("the lesson-note editor keeps its edit view", () => {
  const schema = new Schema({ nodes: { doc: { content: "block+" }, codeBlock: { content: "text*", group: "block", code: true }, paragraph: { content: "text*", group: "block" }, text: {} } });
  const doc = schema.node("doc", null, [schema.node("codeBlock", null, [schema.text("←────●════════○────→\n    −2        3")]), schema.node("paragraph", null, [schema.text("after")])]);
  const caretIn = EditorState.create({ doc, selection: TextSelection.create(doc, 2) });
  const kinds = (set: ReturnType<typeof buildNumberLineDecorations>) => set.find().map((d: any) => d.type.attrs?.class ?? "widget");
  it("caret inside an editable number line: its source shows (monospace) with the drawing", () => {
    expect(kinds(buildNumberLineDecorations(caretIn, true))).toEqual(expect.arrayContaining(["widget", "lesson-number-line-editing"]));
  });
  it("read-only: the same selection hides the source", () => {
    const k = kinds(buildNumberLineDecorations(caretIn, false));
    expect(k).toEqual(expect.arrayContaining(["widget", "lesson-number-line-source"]));
    expect(k).not.toContain("lesson-number-line-editing");
  });
});
