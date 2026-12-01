import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, TextSelection, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Node as PMNode } from "@tiptap/pm/model";
import { findNumberLines, isNumberLineRay, numberLineArtSvg } from "@/lib/lessonnotes/numberLineArt";

const KEY = new PluginKey<DecorationSet>("number-line-art");

type Range = { from: number; to: number; source: number; hide: Array<[number, number, "node" | "inline"]>; svg: string };

/** Where text number lines sit in the document and how to draw them. The
 *  label row may be in the same block or the block above/below it. */
export function numberLineArtRanges(doc: PMNode): Range[] {
  const out: Range[] = [];
  const visit = (parent: PMNode, start: number) => {
    const kids: Array<{ node: PMNode; pos: number }> = [];
    parent.forEach((node, offset) => kids.push({ node, pos: start + offset }));
    let i = 0;
    while (i < kids.length) {
      if (!kids[i].node.isTextblock) {
        const { node, pos } = kids[i];
        if (node.childCount && !node.isAtom) visit(node, pos + 1);
        i++;
        continue;
      }
      // A run of consecutive text blocks, read as one list of lines.
      const run: Array<{ node: PMNode; pos: number }> = [];
      while (i < kids.length && kids[i].node.isTextblock) run.push(kids[i++]);
      const lines: string[] = [];
      const owner: number[] = [];
      const offsetInNode: number[] = [];
      run.forEach((k, r) => {
        let off = 0;
        for (const line of k.node.textContent.split("\n")) {
          lines.push(line); owner.push(r); offsetInNode.push(off); off += line.length + 1;
        }
      });
      if (!lines.some(isNumberLineRay)) continue;
      for (const found of findNumberLines(lines)) {
        const used = new Set<number>();
        for (let l = found.from; l <= found.to; l++) used.add(owner[l]);
        const hide: Range["hide"] = [];
        for (const r of used) {
          const k = run[r];
          const all = lines.every((_, l) => owner[l] !== r || (l >= found.from && l <= found.to));
          if (all && !(found.prefixLength && owner[found.from] === r)) {
            hide.push([k.pos, k.pos + k.node.nodeSize, "node"]);
          } else {
            // Only the drawing's own lines are hidden; "A)" stays visible.
            for (let l = found.from; l <= found.to; l++) {
              if (owner[l] !== r) continue;
              const skip = l === found.from ? found.prefixLength ?? 0 : 0;
              const a = k.pos + 1 + offsetInNode[l] + skip;
              const b = k.pos + 1 + offsetInNode[l] + lines[l].length;
              if (b > a) hide.push([a, b, "inline"]);
            }
          }
        }
        const last = run[Math.max(...used)];
        out.push({ from: run[Math.min(...used)].pos, to: last.pos + last.node.nodeSize, source: last.pos + last.node.nodeSize, hide, svg: numberLineArtSvg(found.art) });
      }
    }
  };
  visit(doc, 0);
  return out;
}

/** `editable` false (a read-only reader: MCQ options and stems, student
 *  lesson notes) never reveals the source text. A read-only document still
 *  has a selection — at its start — which sat inside a number line that
 *  opens the document and drew its text form above the drawing (NB-21). */
export function buildNumberLineDecorations(state: EditorState, editable: boolean): DecorationSet {
  const { doc, selection } = state;
  const decos: Decoration[] = [];
  for (const range of numberLineArtRanges(doc)) {
    // While the caret is inside, the source text stays visible (monospace)
    // so it can be edited; the drawing below always shows the result.
    const editing = editable && selection.from < range.to && selection.to > range.from;
    decos.push(Decoration.widget(range.source, (view) => {
      const el = document.createElement("div");
      el.className = "lesson-number-line";
      el.dataset.testid = "lesson-number-line";
      el.contentEditable = "false";
      el.title = "Number line — click to edit its text";
      el.style.cssText = "margin:0.25rem 0 0.5rem 1.5rem;cursor:text;";
      el.innerHTML = range.svg;
      el.addEventListener("mousedown", (event) => {
        if (!view.editable) return;
        event.preventDefault();
        const at = Math.min(range.to - 1, range.from + 1);
        view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(at))));
        view.focus();
      });
      return el;
    }, { side: -1, key: `number-line:${range.source}:${range.svg}` }));
    if (editing) {
      for (const [from, to, kind] of range.hide) {
        if (kind === "node") decos.push(Decoration.node(from, to, { class: "lesson-number-line-editing", style: "font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;white-space:pre" }));
      }
      continue;
    }
    for (const [from, to, kind] of range.hide) {
      decos.push(kind === "node"
        ? Decoration.node(from, to, { class: "lesson-number-line-source", style: "display:none" })
        : Decoration.inline(from, to, { class: "lesson-number-line-source", style: "display:none" }));
    }
  }
  return DecorationSet.create(doc, decos);
}

/** Draws text number lines as real number lines; the text is kept as is. */
export const NumberLineArt = Extension.create({
  name: "numberLineArt",
  addProseMirrorPlugins() {
    const editor = this.editor;
    // Read-only drawings depend on the document alone (documents are immutable).
    const readOnly = new WeakMap<PMNode, DecorationSet>();
    return [new Plugin<DecorationSet>({
      key: KEY,
      state: {
        init: (_, state) => buildNumberLineDecorations(state, true),
        apply: (tr, old, _prev, state) => (tr.docChanged || tr.selectionSet ? buildNumberLineDecorations(state, true) : old),
      },
      props: {
        decorations(state) {
          let editable = editor?.options?.editable !== false;
          try { editable = editable && editor.isEditable !== false; } catch { /* view not mounted yet */ }
          if (editable) return KEY.getState(state);
          let set = readOnly.get(state.doc);
          if (!set) { set = buildNumberLineDecorations(state, false); readOnly.set(state.doc, set); }
          return set;
        },
      },
    })];
  },
});
