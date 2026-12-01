import { describe, expect, it } from "vitest";
import { getSchema } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { MathInline } from "@/components/lessonnotes/extensions/MathInline";
import { MathBlock } from "@/components/lessonnotes/extensions/MathBlock";
import { Node as PMNode } from "@tiptap/pm/model";
import { numberLineArtSvg, parseNumberLineArt, splitNumberLineArt, type NumberLineArt } from "@/lib/lessonnotes/numberLineArt";
import { numberLineArtRanges } from "@/components/lessonnotes/extensions/NumberLineArt";
import { aiTextToNodes } from "@/lib/lessonnotes/aiToNodes";
import { cleanNoteLines } from "@/lib/agent/noteHygiene";

/** Every label's x, its tick's x and each circle's x, read from the SVG. */
function geometry(svg: string) {
  const ticks = new Map([...svg.matchAll(/data-tick="([^"]+)" x1="([\d.]+)"/g)].map((m) => [m[1], Number(m[2])]));
  const labels = new Map([...svg.matchAll(/data-tick-label="([^"]+)" x="([\d.]+)"/g)].map((m) => [m[1], Number(m[2])]));
  const marks = [...svg.matchAll(/data-mark="(\w+)" cx="([\d.]+)"/g)].map((m) => ({ kind: m[1], x: Number(m[2]) }));
  const shades = [...svg.matchAll(/data-shade="1" x1="([\d.]+)" y1="[\d.]+" x2="([\d.]+)"/g)].map((m) => [Number(m[1]), Number(m[2])]);
  return { ticks, labels, marks, shades };
}

function expectCentred(art: NumberLineArt) {
  const g = geometry(numberLineArtSvg(art));
  expect([...g.labels.keys()]).toEqual(art.ticks.map((t) => t.label));
  for (const [label, x] of g.labels) expect(x).toBe(g.ticks.get(label));
  return g;
}

describe("text number lines render with labels under their ticks", () => {
  it("−2 ≤ x < 3: closed at −2, open at 3, shaded between", () => {
    const art = parseNumberLineArt("←────●═══════════════════○────→", "    −2                   3")!;
    expect(art.marks).toEqual([{ value: -2, closed: true }, { value: 3, closed: false }]);
    expect(art.shaded).toEqual([[-2, 3]]);
    const g = expectCentred(art);
    expect(g.marks).toEqual([{ kind: "closed", x: g.ticks.get("−2") }, { kind: "open", x: g.ticks.get("3") }]);
    expect(g.shades).toEqual([[g.ticks.get("−2"), g.ticks.get("3")]]);
  });

  it("x > 2: open at 2, shaded to the right arrow", () => {
    const art = parseNumberLineArt("←────○═══════════════→", "     2")!;
    expect(art.marks).toEqual([{ value: 2, closed: false }]);
    expect(art.shaded).toEqual([[2, null]]);
    const g = expectCentred(art);
    expect(g.marks[0].x).toBe(g.ticks.get("2"));
    expect(g.shades[0][0]).toBe(g.ticks.get("2"));
    expect(g.shades[0][1]).toBeGreaterThan(g.ticks.get("2")!);
  });

  it("x ≤ −1: closed at −1, shaded to the left arrow", () => {
    const art = parseNumberLineArt("←═══════════════●────→", "               −1")!;
    expect(art.marks).toEqual([{ value: -1, closed: true }]);
    expect(art.shaded).toEqual([[null, -1]]);
    const g = expectCentred(art);
    expect(g.marks[0].x).toBe(g.ticks.get("−1"));
    expect(g.shades[0][1]).toBe(g.ticks.get("−1"));
  });

  it("−3 < x ≤ 4 with every integer labelled: circles land on −3 and 4", () => {
    const ray =   "←──○═══════════════════════●──→";
    const row =   "   −3  −2  −1  0  1  2  3  4";
    const art = parseNumberLineArt(ray, row)!;
    expect(art.ticks.map((t) => t.value)).toEqual([-3, -2, -1, 0, 1, 2, 3, 4]);
    expect(art.marks).toEqual([{ value: -3, closed: false }, { value: 4, closed: true }]);
    const g = expectCentred(art);
    expect(g.marks.map((m) => m.x)).toEqual([g.ticks.get("−3"), g.ticks.get("4")]);
    // Ticks are evenly spaced by value.
    const xs = art.ticks.map((t) => g.ticks.get(t.label)!);
    const gaps = xs.slice(1).map((x, i) => +(x - xs[i]).toFixed(2));
    expect(new Set(gaps).size).toBe(1);
  });

  it("a label row whose spacing was collapsed still maps labels to circles", () => {
    const art = parseNumberLineArt("←────○═══════════════════●────→", "−2 3")!;
    expect(art.marks).toEqual([{ value: -2, closed: false }, { value: 3, closed: true }]);
    const full = parseNumberLineArt("←○══════════════════════●→", "−3 −2 −1 0 1 2 3 4")!;
    expect(full.marks).toEqual([{ value: -3, closed: false }, { value: 4, closed: true }]);
  });

  it("all four options are drawn at the same size", () => {
    const sizes = ["●═══○", "○═══○", "○═══●", "●═══●"].map((mid) =>
      numberLineArtSvg(parseNumberLineArt(`←────${mid}────→`, "−2 3")!).match(/viewBox="([^"]+)"/)![1]);
    expect(new Set(sizes).size).toBe(1);
  });
});

const Q3 = [
  "Question 3",
  "Represent −2 ≤ x < 3 on a number line.",
  "A.",
  "←────○═══════════════════○────→",
  "    −2                   3",
  "B.",
  "←────●═══════════════════○────→",
  "    −2                   3",
].join("\n");

describe("AI Edit and Copilot output", () => {
  const schema = getSchema([StarterKit, MathInline, MathBlock]);

  it("AI Edit keeps the label row in the number-line block, and the editor draws it", () => {
    const nodes = aiTextToNodes(Q3);
    const blocks = nodes.filter((n: any) => n.type === "codeBlock");
    // The label row stays in the same block as its line (it used to become a
    // loose paragraph of text under it), rebuilt to the standard drawing.
    const arts = blocks.map((b: any) => parseNumberLineArt(...(b.content[0].text.split("\n") as [string, string]))!);
    expect(arts.map((a: NumberLineArt) => a.marks)).toEqual([
      [{ value: -2, closed: false }, { value: 3, closed: false }],
      [{ value: -2, closed: true }, { value: 3, closed: false }],
    ]);
    expect(nodes.some((n: any) => n.type === "paragraph" && /^\s*−2\s+3\s*$/.test(n.content?.[0]?.text ?? ""))).toBe(false);
    const doc = PMNode.fromJSON(schema, { type: "doc", content: nodes });
    const ranges = numberLineArtRanges(doc);
    expect(ranges).toHaveLength(2);
    for (const r of ranges) expectCentred(parseNumberLineArt(...(textOf(doc, r.from).split("\n") as [string, string]))!);
  });

  it("notes saved before (label row as its own collapsed paragraph) are drawn without regenerating", () => {
    const doc = PMNode.fromJSON(schema, { type: "doc", content: [
      { type: "paragraph", content: [{ type: "text", text: "Represent x > 2 on a number line." }] },
      { type: "paragraph", content: [{ type: "text", text: "A." }] },
      { type: "codeBlock", content: [{ type: "text", text: "←────○═══════════════→" }] },
      { type: "paragraph", content: [{ type: "text", text: "2" }] },
      { type: "paragraph", content: [{ type: "text", text: "Correct Answer: A" }] },
    ] });
    const ranges = numberLineArtRanges(doc);
    expect(ranges).toHaveLength(1);
    expect(ranges[0].hide).toHaveLength(2);
    const g = geometry(ranges[0].svg);
    expect(g.labels.get("2")).toBe(g.ticks.get("2"));
    expect(g.marks).toEqual([{ kind: "open", x: g.ticks.get("2") }]);
  });

  it("Copilot's one-line-per-block text is read back into a number line", () => {
    const lines = cleanNoteLines("A.\n←────●═══════════════●────→\n    −2               3");
    const parts = splitNumberLineArt(lines);
    const art = parts.find((p) => "art" in p) as { art: NumberLineArt };
    expect(art.art.marks).toEqual([{ value: -2, closed: true }, { value: 3, closed: true }]);
    expectCentred(art.art);
  });
});

function textOf(doc: PMNode, pos: number): string {
  return doc.nodeAt(pos)!.textContent;
}
