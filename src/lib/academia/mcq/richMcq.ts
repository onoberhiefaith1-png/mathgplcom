// NB-17: keep a multiple-choice question's STRUCTURE on its way to the MCQ
// engine. The lesson note's own nodes (TipTap JSON) for the stem and for each
// option are cut out of the approved note and stored next to the plain text,
// so Practice / Play / exam / smartboard draw a matrix, table, number line,
// diagram or image with the lesson note's own renderer. Plain-text questions
// carry no nodes and render exactly as before.

import { isMcqAnswerLabel } from "@/lib/lessonnotes/inlineMcq";
import { nodeText } from "@/lib/lessonnotes/lessonOutline";
import type { McqQuestion } from "./core";

type Node = { type?: string; text?: string; attrs?: Record<string, unknown>; content?: Node[]; marks?: unknown[] };

/** Nodes plain text already draws identically. */
const PLAIN = new Set(["doc", "paragraph", "text", "hardBreak", "mathInline", "math_inline", "heading"]);

/** True when the nodes hold anything plain text would lose. */
export function hasStructure(nodes: unknown[] | null | undefined): boolean {
  const walk = (n: Node | undefined): boolean => !!n && (!PLAIN.has(String(n.type)) || (n.content ?? []).some(walk));
  return (nodes ?? []).some((n) => walk(n as Node));
}

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

/** A paragraph with hard breaks becomes one paragraph per line, so
 *  "A. …⏎B. …" splits into its options. Lists give their items' blocks. */
function blocks(nodes: Node[]): Node[] {
  const out: Node[] = [];
  for (const n of nodes) {
    if (!n) continue;
    if (n.type === "orderedList" || n.type === "bulletList") { for (const item of n.content ?? []) out.push(...blocks(item.content ?? [])); continue; }
    if (n.type === "heading") continue; // the question heading is the app's
    if (n.type === "paragraph" && (n.content ?? []).some((c) => c.type === "hardBreak")) {
      let cur: Node[] = [];
      const push = () => { out.push({ ...n, content: cur }); cur = []; };
      for (const c of n.content ?? []) { if (c.type === "hardBreak") push(); else cur.push(c); }
      push();
      continue;
    }
    out.push(n);
  }
  return out.filter((n) => n.type !== "paragraph" || (n.content ?? []).length);
}

/** Remove a leading label ("B. ", "24. ") from a block's first text. */
function stripLead(node: Node, re: RegExp): Node | null {
  const copy = clone(node);
  const kids = copy.content ?? [];
  const first = kids.findIndex((k) => k.type === "text");
  if (first !== 0) return copy;
  const t = String(kids[0].text ?? "").replace(re, "");
  if (t) kids[0] = { ...kids[0], text: t.replace(/^\s+/, "") || t };
  else kids.shift();
  if (kids[0]?.type === "text" && !String(kids[0].text).trim()) kids.shift();
  copy.content = kids;
  return copy.type === "paragraph" && !kids.length ? null : copy;
}

const OPT_START = /^\s*(?:\(([A-Fa-f])\)|([A-Fa-f])[.)])\s*/;
const NUM_START = /^\s*(?:question\s*)?\d{1,3}\s*[.):]\s*/i;

/** Cut the stem and each option's nodes out of a question's lesson-note
 *  nodes. Only parts that carry structure are returned. */
export function richMcqParts(nodes: unknown[], labels: string[]): { nodes?: Node[]; options: Record<string, Node[]> } {
  const stem: Node[] = [];
  const options: Record<string, Node[]> = {};
  let current: string | null = null;
  let first = true;
  for (const block of blocks(nodes as Node[])) {
    const text = nodeText(block).trim();
    if (isMcqAnswerLabel(text)) break;
    // Several options on one line ("A. 2  B. 3") stay as text.
    if ([...text.matchAll(/(?:^|\s)\(?[A-F][.)]\s/g)].length >= 2 && !hasStructure([block])) { current = "__inline"; continue; }
    const opt = text.match(OPT_START);
    const label = opt ? (opt[1] ?? opt[2]).toUpperCase() : null;
    if (label && labels.includes(label) && !options[label]) {
      current = label;
      options[label] = [];
      const rest = stripLead(block, OPT_START);
      if (rest) options[label].push(rest);
      continue;
    }
    if (current === "__inline") continue;
    if (current) { options[current].push(block); continue; }
    const rest = first ? stripLead(block, NUM_START) : block;
    first = false;
    if (rest) stem.push(rest);
  }
  const out: { nodes?: Node[]; options: Record<string, Node[]> } = { options: {} };
  if (hasStructure(stem)) out.nodes = stem;
  for (const [label, list] of Object.entries(options)) if (hasStructure(list)) out.options[label] = list;
  return out;
}

/** Attach the approved nodes to a parsed question (text is untouched). */
export function withRichNodes<Q extends Pick<McqQuestion, "options"> & { nodes?: unknown[] | null }>(question: Q, nodes: unknown[]): Q {
  if (!hasStructure(nodes)) return question;
  const parts = richMcqParts(nodes, question.options.map((o) => o.label));
  return {
    ...question,
    ...(parts.nodes ? { nodes: parts.nodes } : {}),
    options: question.options.map((o) => (parts.options[o.label] ? { ...o, nodes: parts.options[o.label] } : o)),
  };
}
