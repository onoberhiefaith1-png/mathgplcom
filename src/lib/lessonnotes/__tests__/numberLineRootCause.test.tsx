import { JSDOM } from "jsdom";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { getSchema } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { Node as PMNode } from "@tiptap/pm/model";
import { MathInline } from "@/components/lessonnotes/extensions/MathInline";
import { MathBlock } from "@/components/lessonnotes/extensions/MathBlock";
import { numberLineArtRanges } from "@/components/lessonnotes/extensions/NumberLineArt";
import McqText from "@/components/academia/mcq/McqText";
import { aiTextToNodes } from "@/lib/lessonnotes/aiToNodes";
import { parseDocumentToSections } from "@/lib/lessonnotes/syncDocumentToNotebook";
import { cleanNoteLines } from "@/lib/agent/noteHygiene";
import { parseInlineMcq } from "@/lib/lessonnotes/inlineMcq";
import { extractLessonMcqs } from "@/lib/academia/mcq/extractLessonMcqs";
import {
  canonicaliseNumberLines, numberLineArtSvg, numberLineArtText, parseNumberLineArt, splitNumberLineArt, type NumberLineArt,
} from "@/lib/lessonnotes/numberLineArt";

vi.mock("@/lib/notebook/mathRender", async (orig) => ({ ...(await orig<any>()), renderMathInline: (text: string) => text }));

const schema = getSchema([StarterKit, MathInline, MathBlock]);

// Question 21 as pasted from ChatGPT: option A's labels are spread wide but
// the ticks under them are off (the circle sits between 1 and 2); B–D have
// their labels squashed onto one short row over a long line.
const Q21 = [
  "Question 21",
  "Represent x > 2 on a number line.",
  "A)",
  "   -1        0         1          2",
  "<---|---|---|-----o==============>",
  "B)",
  "-1 0 1 2 3 4 5",
  "<----|----|----|----●====|====|====|====>",
  "C)",
  "-1 0 1 2 3 4 5",
  "<====|====|====|====o----|----|----|---->",
  "D)",
  "-1 0 1 2 3 4 5",
  "<====|====|====|====●----|----|----|---->",
  "Correct Answer: A",
].join("\n");

const expected = {
  A: { marks: [{ value: 2, closed: false }], shaded: [[2, null]] },
  B: { marks: [{ value: 2, closed: true }], shaded: [[2, null]] },
  C: { marks: [{ value: 2, closed: false }], shaded: [[null, 2]] },
  D: { marks: [{ value: 2, closed: true }], shaded: [[null, 2]] },
};

function geometry(svg: string) {
  const ticks = new Map([...svg.matchAll(/data-tick="([^"]+)" x1="([\d.]+)"/g)].map((m) => [m[1], Number(m[2])]));
  const labels = [...svg.matchAll(/data-tick-label="([^"]+)" x="([\d.]+)"/g)].map((m) => [m[1], Number(m[2])] as const);
  const marks = [...svg.matchAll(/data-mark="(\w+)" cx="([\d.]+)"/g)].map((m) => ({ kind: m[1], x: Number(m[2]) }));
  return { ticks, labels, marks };
}
function expectStandard(art: NumberLineArt) {
  const g = geometry(numberLineArtSvg(art));
  for (const [label, x] of g.labels) expect(x).toBe(g.ticks.get(label));
  const xs = art.ticks.map((t) => g.ticks.get(t.label)!);
  expect(new Set(xs.slice(1).map((x, i) => +(x - xs[i]).toFixed(3))).size).toBe(1); // equal spacing
  for (const m of g.marks) expect([...g.ticks.values()]).toContain(m.x);
}
const artsIn = (text: string) => splitNumberLineArt(text.split("\n")).flatMap((p) => ("art" in p ? [p.art] : []));

describe("1) AI Edit / compiler rebuild any ASCII number line to the standard", () => {
  it("ChatGPT-style paste with broken spacing (Q21 A) and squashed labels (B–D)", () => {
    const arts = artsIn(Q21);
    expect(arts).toHaveLength(4);
    Object.values(expected).forEach((want, i) => {
      expect({ marks: arts[i].marks, shaded: arts[i].shaded }).toEqual(want);
      expectStandard(arts[i]);
    });
    expect(arts[0].ticks.map((t) => t.label)).toEqual(["−1", "0", "1", "2"]);
    expect(arts[1].ticks.map((t) => t.label)).toEqual(["−1", "0", "1", "2", "3", "4", "5"]);
  });

  it("the standard drawing has one tick per label, each label under its tick, and reads back exactly", () => {
    const text = numberLineArtText(artsIn(Q21)[1]);
    const [ray, row] = text.split("\n");
    const ticks = Array.from(ray).map((ch, i) => (/[┼○●]/.test(ch) ? i : -1)).filter((i) => i >= 0);
    const digits = [...row.matchAll(/\d/g)].map((m) => m.index!);
    expect(digits).toEqual(ticks);
    expect(ray.startsWith("←") && ray.endsWith("→")).toBe(true);
    // Collapsing or trimming the label row (copy/paste) changes nothing.
    const squashed = `${ray}\n${row.trim().split(/\s+/).join(" ")}`;
    expect(artsIn(squashed)[0]).toEqual(artsIn(text)[0]);
    expect(canonicaliseNumberLines(text)).toBe(text);
  });

  it("AI Edit output: every option becomes a standard number-line block the editor draws", () => {
    const nodes = aiTextToNodes(Q21);
    const blocks = nodes.filter((n: any) => n.type === "codeBlock").map((b: any) => b.content[0].text as string);
    expect(blocks).toHaveLength(4);
    blocks.forEach((b, i) => expect(artsIn(b)[0].marks).toEqual(Object.values(expected)[i].marks));
    const doc = PMNode.fromJSON(schema, { type: "doc", content: nodes });
    expect(numberLineArtRanges(doc)).toHaveLength(4);
    // Nothing was dropped as "ASCII art", and no loose label rows remain.
    expect(nodes.some((n: any) => n.type === "paragraph" && /^-?1 0 1 2/.test(n.content?.[0]?.text ?? ""))).toBe(false);
  });

  it("the 50-MCQ compiler reads the options as standard number lines", () => {
    const doc = { type: "doc", content: aiTextToNodes(Q21) };
    const { questions } = extractLessonMcqs(doc);
    expect(questions).toHaveLength(1);
    expect(questions[0].options.map((o) => artsIn(o.text)[0]?.marks)).toEqual(Object.values(expected).map((e) => e.marks));
  });
});

describe("2–3) a manually aligned line keeps its positions through save and assign", () => {
  // Faith's hand-aligned option A: the 2 pushed over its tick, label row
  // above the line, kept as its own paragraph in the lesson note.
  const manual = {
    type: "doc",
    content: [
      { type: "heading", attrs: { level: 3, sessionKind: "exercise" }, content: [{ type: "text", text: "Question 21" }] },
      { type: "paragraph", content: [{ type: "text", text: "Represent x > 2 on a number line." }] },
      { type: "paragraph", content: [{ type: "text", text: "A)" }] },
      { type: "paragraph", content: [{ type: "text", text: "    -1   0   1   2   3" }] },
      { type: "codeBlock", content: [{ type: "text", text: "<---|---|---|---o===|===>" }] },
      { type: "paragraph", content: [{ type: "text", text: "B)" }] },
      { type: "codeBlock", content: [{ type: "text", text: "<---|---|---|---●===|===>\n    -1   0   1   2   3" }] },
      { type: "paragraph", content: [{ type: "text", text: "Correct Answer: A" }] },
    ],
  };

  it("lesson note, stored question and MCQ option draw the identical number line", () => {
    const doc = PMNode.fromJSON(schema, manual);
    const noteSvgs = numberLineArtRanges(doc).map((r) => r.svg);
    expect(noteSvgs).toHaveLength(2);
    // Save: the problem text written to notebook_blocks.
    const problem = parseDocumentToSections(manual).flatMap((s: any) => s.subsections).find((s: any) => s.problem)!.problem as string;
    const stored = cleanNoteLines(problem).join("\n");
    // Assign: the same canonical read the assign step does, then parse.
    const mcq = parseInlineMcq(canonicaliseNumberLines(stored))!;
    expect(mcq.answer).toBe("A");
    const optionSvgs = mcq.options.map((o) => numberLineArtSvg(artsIn(o.text)[0]));
    expect(optionSvgs).toEqual(noteSvgs);
    const g = geometry(optionSvgs[0]);
    expect(g.marks).toEqual([{ kind: "open", x: g.ticks.get("2") }]);
  });

  it("MCQ option renderer (Practice/Play) draws the stored option as the standard line", async () => {
    const dom = new JSDOM("<!doctype html><body></body>");
    for (const key of ["window", "document", "navigator", "HTMLElement", "Node"]) vi.stubGlobal(key, (dom.window as any)[key]);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const host = document.createElement("div"), root = createRoot(host);
    try {
      // Q21 option B exactly as stored before the fix (squashed labels).
      await act(async () => root.render(<McqText text={"-1 0 1 2 3 4 5\n<----|----|----|----●====|====|====|====>"} k="B" />));
      const svg = host.querySelector("[data-testid=mcq-number-line] svg")!;
      expect(svg).toBeTruthy();
      const labels = [...svg.querySelectorAll("text[data-tick-label]")].map((t) => [t.textContent, t.getAttribute("x")]);
      const ticks = [...svg.querySelectorAll("line[data-tick]")].map((l) => [l.getAttribute("data-tick"), l.getAttribute("x1")]);
      expect(labels).toEqual(ticks);
      const mark = svg.querySelector("circle")!;
      expect(mark.getAttribute("data-mark")).toBe("closed");
      expect(mark.getAttribute("cx")).toBe(ticks.find(([l]) => l === "2")![1]);
      expect(host.textContent).not.toMatch(/-1 0 1/);
    } finally { await act(async () => root.unmount()); vi.unstubAllGlobals(); }
  });
});

it("parseNumberLineArt keeps the earlier unicode drawings working", () => {
  expect(parseNumberLineArt("←────●═══════════════════○────→", "    −2                   3")!.marks)
    .toEqual([{ value: -2, closed: true }, { value: 3, closed: false }]);
});
