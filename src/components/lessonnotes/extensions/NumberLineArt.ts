import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Node as PMNode } from "@tiptap/pm/model";
import { isNumberLineRay, numberLineArtSvg, parseNumberLineArt } from "@/lib/lessonnotes/numberLineArt";

const KEY = new PluginKey<DecorationSet>("number-line-art");

/** Where a text number line sits in the document and how to draw it. */
export function numberLineArtRanges(doc: PMNode): Array<{ from: number; to: number; hide: Array<[number, number]>; svg: string }> {
  const out: Array<{ from: number; to: number; hide: Array<[number, number]>; svg: string }> = [];
  const visit = (parent: PMNode, start: number) => {
    const kids: Array<{ node: PMNode; pos: number }> = [];
    parent.forEach((node, offset) => kids.push({ node, pos: start + offset }));
    for (let i = 0; i < kids.length; i++) {
      const { node, pos } = kids[i];
      if (!node.isTextblock) {
        if (node.childCount && !node.isAtom) visit(node, pos + 1);
        continue;
      }
      const lines = node.textContent.split("\n");
      if (!lines.some(isNumberLineRay)) continue;
      // Label row inside the same block (new notes) or the next paragraph
      // (notes saved before, where the spacing was collapsed).
      let art = lines.length >= 2 ? parseNumberLineArt(lines[0], lines.slice(1).join(" ")) : null;
      const hide: Array<[number, number]> = [[pos, pos + node.nodeSize]];
      if (!art && lines.length === 1 && kids[i + 1]?.node.isTextblock) {
        art = parseNumberLineArt(lines[0], kids[i + 1].node.textContent);
        if (art) { hide.push([kids[i + 1].pos, kids[i + 1].pos + kids[i + 1].node.nodeSize]); i++; }
      }
      if (art) out.push({ from: pos, to: hide[hide.length - 1][1], hide, svg: numberLineArtSvg(art) });
    }
  };
  visit(doc, 0);
  return out;
}

function build(doc: PMNode): DecorationSet {
  const decos: Decoration[] = [];
  for (const range of numberLineArtRanges(doc)) {
    decos.push(Decoration.widget(range.from, () => {
      const el = document.createElement("div");
      el.className = "lesson-number-line";
      el.dataset.testid = "lesson-number-line";
      el.contentEditable = "false";
      el.style.cssText = "margin:0.25rem 0 0.5rem 1.5rem;";
      el.innerHTML = range.svg;
      return el;
    }, { side: -1, key: `number-line:${range.from}:${range.svg.length}:${range.svg}` }));
    for (const [from, to] of range.hide) {
      decos.push(Decoration.node(from, to, { class: "lesson-number-line-source", style: "display:none" }));
    }
  }
  return DecorationSet.create(doc, decos);
}

/** Draws text number lines as real number lines; the text is kept as is. */
export const NumberLineArt = Extension.create({
  name: "numberLineArt",
  addProseMirrorPlugins() {
    return [new Plugin<DecorationSet>({
      key: KEY,
      state: {
        init: (_, { doc }) => build(doc),
        apply: (tr, old) => (tr.docChanged ? build(tr.doc) : old),
      },
      props: { decorations(state) { return KEY.getState(state); } },
    })];
  },
});
