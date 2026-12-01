// NB-17: matrices from AI Edit / Copilot become the Matrix tool's node, and the
// MCQ engine keeps every structure (matrix, table, number line, diagram,
// image, fraction) exactly as approved in the lesson note.
import { act, type ReactElement } from "react";
import { JSDOM } from "jsdom";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { aiTextToNodes } from "@/lib/lessonnotes/aiToNodes";
import { matricesToLatex } from "@/lib/lessonnotes/matrixText";
import { extractLessonMcqs } from "@/lib/academia/mcq/extractLessonMcqs";
import { docToLines, type McqQuestion } from "@/lib/academia/mcq/core";
import { withRichNodes } from "@/lib/academia/mcq/richMcq";
import { parseInlineMcq } from "@/lib/lessonnotes/inlineMcq";

const matrix = (rows: string[][], br = "[") => ({
  type: "mathStructure",
  attrs: { kind: "matrix", attrs: { rows: rows.length, cols: rows[0].length, br } },
  content: rows.flat().map((c) => ({ type: "mathSlot", content: [{ type: "text", text: c }] })),
});
const p = (...c: any[]) => ({ type: "paragraph", content: c.map((x) => (typeof x === "string" ? { type: "text", text: x } : x)) });
const heading = (t: string) => ({ type: "heading", attrs: { level: 3, sessionKind: "exercise" }, content: [{ type: "text", text: t }] });

/** Every matrix node in a node tree, as [br, cells]. */
const matrices = (nodes: unknown): Array<[string, string[]]> => {
  const out: Array<[string, string[]]> = [];
  const walk = (n: any) => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach(walk);
    if (n.type === "mathStructure" && n.attrs?.kind === "matrix") {
      out.push([n.attrs.attrs.br, n.content.map((s: any) => (s.content ?? []).map((t: any) => t.text).join(""))]);
      return;
    }
    walk(n.content);
  };
  walk(nodes);
  return out;
};

// Faith's hand-built JAMB 2016/2017 Q24 and Q25.
const JAMB = { type: "doc", content: [
  heading("Question 24"),
  p("Given that det ", matrix([["K", "3"], ["2", "5"]]), " = 14, find k."),
  p("A. 2"), p("B. 3"), p("C. 5"), p("D. 4"), p("Correct Answer: D"),
  heading("Question 25"),
  p("Find the inverse of the matrix ", matrix([["2", "1"], ["3", "2"]], "(")),
  p("A. ", matrix([["2", "1"], ["3", "2"]])), p("B. ", matrix([["2", "-1"], ["-3", "2"]])),
  p("C. ", matrix([["-2", "1"], ["3", "-2"]])), p("D. ", matrix([["2", "-3"], ["-1", "2"]])),
  p("Correct Answer: B"),
] };

describe("AI Edit / Copilot: matrix content becomes the Matrix tool's node", () => {
  const cases: Array<[string, string, Array<[string, string[]]>]> = [
    ["inline square brackets", "Given that det [K 3; 2 5] = 14, find k.", [["[", ["K", "3", "2", "5"]]]],
    ["inline parentheses", "Find the inverse of the matrix ( 2 1 ; 3 2 )", [["(", ["2", "1", "3", "2"]]]],
    ["nested list", "B. [[2,-1],[-3,2]]", [["[", ["2", "-1", "-3", "2"]]]],
    ["ChatGPT pipe rows", "Find the inverse of the matrix\n| 2 1 |\n| 3 2 |", [["[", ["2", "1", "3", "2"]]]],
    ["determinant bars", "det | K 3 |\n    | 2 5 | = 14", [["|", ["K", "3", "2", "5"]]]],
    ["bracket rows", "A = [2 1]\n    [3 2]", [["[", ["2", "1", "3", "2"]]]],
    ["drawn brackets", "⎡2 1⎤\n⎣3 2⎦", [["[", ["2", "1", "3", "2"]]]],
    ["LaTeX pmatrix", "Find the transpose of \\begin{pmatrix}1 & 2\\\\3 & 4\\end{pmatrix}", [["(", ["1", "2", "3", "4"]]]],
    ["LaTeX array", "\\left[\\begin{array}{cc}2 & 1\\\\3 & 2\\end{array}\\right]", [["[", ["2", "1", "3", "2"]]]],
    ["3x3", "Find det [1 2 3; 0 1 4; 5 6 0]", [["[", ["1", "2", "3", "0", "1", "4", "5", "6", "0"]]]],
    ["numbers scattered across lines", "24. Given that det\nK 3\n2 5\n= 14, find k.", [["[", ["K", "3", "2", "5"]]]],
  ];
  for (const [name, input, expected] of cases) {
    it(name, () => expect(matrices(aiTextToNodes(input))).toEqual(expected));
  }

  it("options: a bare label followed by rows becomes that option's matrix", () => {
    const text = matricesToLatex("Find the inverse of the matrix\n2 1\n3 2\nA.\n2 -1\n-3 2\nB.\n[1 0]\n[0 1]");
    expect(text.split("\n")).toEqual([
      "Find the inverse of the matrix \\begin{bmatrix}2 & 1 \\\\ 3 & 2\\end{bmatrix}",
      "A. \\begin{bmatrix}2 & -1 \\\\ -3 & 2\\end{bmatrix}",
      "B. \\begin{bmatrix}1 & 0 \\\\ 0 & 1\\end{bmatrix}",
    ]);
  });

  it("leaves tables, number pairs and ordinary text alone", () => {
    for (const t of ["x | f | fx\n10 | 3 | 30\n12 | 4 | 48", "Solve 2x + 3 = 7\n2 3\n4 5", "The interval [2, 3) and (1, 4)", "|x - 2| = 5"]) {
      expect(matricesToLatex(t)).toBe(t);
      expect(matrices(aiTextToNodes(t))).toEqual([]);
    }
  });

  it("AI Edit 50-MCQ text with messy matrices goes through to the MCQ engine as matrices", () => {
    const ai = [
      "**Question 24**", "Given that det [K 3; 2 5] = 14, find k.", "A. 2", "B. 3", "C. 5", "D. 4", "Correct Answer: D",
      "**Question 25**", "Find the inverse of the matrix", "| 2 1 |", "| 3 2 |",
      "A.", "[2 1]", "[3 2]", "B.", "[2 -1]", "[-3 2]", "C.", "[-2 1]", "[3 -2]", "D.", "[2 -3]", "[-1 2]", "Correct Answer: B",
    ].join("\n");
    const doc = { type: "doc", content: aiTextToNodes(ai, { sessionHeadings: true }) };
    const { questions } = extractLessonMcqs(doc);
    expect(questions.map((q) => q.answer)).toEqual(["D", "B"]);
    expect(matrices(questions[0].nodes)).toEqual([["[", ["K", "3", "2", "5"]]]);
    expect(matrices(questions[1].nodes)).toEqual([["[", ["2", "1", "3", "2"]]]);
    expect(questions[1].options.map((o) => matrices(o.nodes)[0]?.[1].join(" "))).toEqual(["2 1 3 2", "2 -1 -3 2", "-2 1 3 -2", "2 -3 -1 2"]);
  });
});

describe("MCQ engine keeps the structure approved in the lesson note", () => {
  it("Q24/Q25: the text is never the cells run together, and the nodes are the note's own", () => {
    expect(docToLines(JAMB)).not.toContain("Given that det K325 = 14, find k.");
    const { questions } = extractLessonMcqs(JAMB);
    expect(questions[0].text).toBe("Given that det \\begin{bmatrix}K & 3 \\\\ 2 & 5\\end{bmatrix} = 14, find k.");
    expect(questions[0].options.map((o) => o.text)).toEqual(["2", "3", "5", "4"]);
    expect(questions[0].options.every((o) => !o.nodes)).toBe(true); // plain options stay plain
    expect(questions[0].nodes).toEqual([JAMB.content[1]]);
    expect(questions[1].text).toBe("Find the inverse of the matrix \\begin{pmatrix}2 & 1 \\\\ 3 & 2\\end{pmatrix}");
    expect(questions[1].options[1].text).toBe("\\begin{bmatrix}2 & -1 \\\\ -3 & 2\\end{bmatrix}");
    expect(questions[1].options.map((o) => o.nodes)).toEqual([9, 10, 11, 12].map((i) => [p((JAMB.content[i] as any).content[1])]));
  });

  it("a table, a number line, a diagram, an image and a fraction travel with their question", () => {
    const table = { type: "mathTable", attrs: { tableId: "freq", tableName: "Frequency", input: 0, generated: null, edits: {} } };
    const line = { type: "codeBlock", content: [{ type: "text", text: "←────○════════○────→\n    −2        3" }] };
    const diagram = { type: "geometryDiagram", attrs: { scene: { shapes: [] } } };
    const image = p("A. ", { type: "emojiMedia", attrs: { src: "emoji/cat.png", kind: "image", height: 48 } });
    const fraction = { type: "mathStructure", attrs: { kind: "fraction", attrs: {} }, content: [{ type: "mathSlot", content: [{ type: "text", text: "1" }] }, { type: "mathSlot", content: [{ type: "text", text: "2" }] }] };
    const doc = { type: "doc", content: [
      heading("Question 1"), p("Use the table to find the mode."), table, diagram,
      image, p("B. ", fraction), p("C."), line, p("D. 4"), p("Correct Answer: B"),
    ] };
    const [q] = extractLessonMcqs(doc).questions;
    expect(q.answer).toBe("B");
    expect(q.nodes).toEqual([p("Use the table to find the mode."), table, diagram]);
    expect(q.options.map((o) => o.label)).toEqual(["A", "B", "C", "D"]);
    expect(q.options[0].nodes).toEqual([{ type: "paragraph", content: [image.content[1]] }]);
    expect(q.options[1].nodes).toEqual([p(fraction)]);
    expect(q.options[1].text).toBe("\\frac{1}{2}");
    expect(q.options[2].nodes).toEqual([line]);
    expect(q.options[3].nodes).toBeUndefined();
  });

  it("single Assign: the parsed question picks up its segment's nodes", () => {
    const nodes = JAMB.content.slice(8, 14);
    const parsed = parseInlineMcq(docToLines({ type: "doc", content: nodes }).join("\n"))!;
    const q = withRichNodes<McqQuestion>({ n: 1, ...parsed }, nodes);
    expect(matrices(q.nodes)).toEqual([["(", ["2", "1", "3", "2"]]]);
    expect(q.options.map((o) => matrices(o.nodes).length)).toEqual([1, 1, 1, 1]);
  });
});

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

describe("McqText draws the approved nodes with the lesson note renderer", () => {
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

  it("a matrix option renders as the Matrix tool's structure, not digits", async () => {
    const { questions } = extractLessonMcqs(JAMB);
    const o = questions[1].options[1];
    const { host, done } = await mount({ text: o.text, nodes: o.nodes, k: "B" });
    try {
      expect(host.querySelector("[data-testid=mcq-rich] .lesson-doc")).toBeTruthy();
      expect(host.querySelector("[data-testid=mcq-rich] .math-struct")).toBeTruthy();
      expect([...host.querySelectorAll("[data-math-slot]")].map((s) => s.textContent)).toEqual(["2", "-1", "-3", "2"]);
    } finally { await done(); }
  }, 20_000);

  it("old plain-text questions still render as before", async () => {
    const { host, done } = await mount({ text: "x = 3", k: "A" });
    try {
      expect(host.querySelector("[data-testid=mcq-rich]")).toBeNull();
      expect(host.textContent).toContain("3");
    } finally { await done(); }
  }, 20_000);
});
