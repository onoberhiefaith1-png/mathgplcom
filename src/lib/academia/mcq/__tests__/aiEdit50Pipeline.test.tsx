// AI Edit → multiple-choice engine, end to end, with a realistic 50-question upload.
import { beforeAll, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  doc: null as unknown,
  rows: { notebook_sections: [] as any[], notebook_subsections: [] as any[], notebook_blocks: [] as any[] },
  writes: [] as { table: string; value: any }[],
}));

vi.mock("@/integrations/supabase/client", () => {
  const rowsQuery = (table: keyof typeof state.rows) => {
    const filters: ((r: any) => boolean)[] = [];
    const q: any = {
      select: () => q, order: () => q,
      eq: (k: string, v: unknown) => { filters.push((r) => r[k] === v); return q; },
      in: (k: string, v: unknown[]) => { filters.push((r) => v.includes(r[k])); return q; },
      then: (res: any, rej: any) => Promise.resolve({ data: state.rows[table].filter((r) => filters.every((f) => f(r))), error: null }).then(res, rej),
    };
    return q;
  };
  return { supabase: {
    auth: { getUser: async () => ({ data: { user: { id: "teacher" } } }) },
    from: (table: string) => {
      if (table === "notebooks") {
        const q: any = { select: () => q, eq: () => q, single: async () => ({ data: { id: "note", title: "SS2 Mathematics — 50 MCQs", document_json: state.doc }, error: null }) };
        return q;
      }
      if (table in state.rows) return rowsQuery(table as keyof typeof state.rows);
      if (table === "academia_mcq_papers") return { insert: async (value: unknown) => { state.writes.push({ table, value }); return { error: null }; } };
      if (table === "academia_activities") return {
        select: () => ({ eq: async () => ({ data: [], error: null }) }),
        insert: (value: unknown) => { state.writes.push({ table, value }); return { select: () => ({ single: async () => ({ data: { id: "activity" }, error: null }) }) }; },
      };
      if (table === "academia_mcq_items") return { insert: async (value: unknown) => { state.writes.push({ table, value }); return { error: null }; } };
      throw new Error(`Unexpected table ${table}`);
    },
  } };
});

import { composeSessionNodes } from "@/lib/lessonnotes/subsequentSubtopic";
import { parseDocumentToSections } from "@/lib/lessonnotes/syncDocumentToNotebook";
import { cleanNoteLines } from "@/lib/agent/noteHygiene";
import { aiTextToNodes } from "@/lib/lessonnotes/aiToNodes";
import { sanitizePresentation } from "@/lib/lessonnotes/outputHygiene";
import { assignPaperToSession, previewNote, savePaper } from "../api";
import { markPaper } from "../core";
import { renderToStaticMarkup } from "react-dom/server";
import { renderMathInline } from "@/lib/notebook/mathRender";
import { withActivityLink } from "../links";
import { matchLessonSolutions, stemKey } from "../lessonSolutions";
import { aiEdit50Questions, aiEdit50Source } from "./fixtures/aiEdit50";

const expected = aiEdit50Questions();
const plain = (s: string) => stemKey(s);

beforeAll(() => {
  // 1. AI Edit Accept: the arranged proposal becomes the note document.
  const nodes = composeSessionNodes(aiEdit50Source(), { type: "doc", content: [{ type: "paragraph" }] });
  state.doc = { type: "doc", content: nodes };
  // 2. The note's save writes one question row per question, with its Solution
  //    turned into Floating Numbers lines (one per working line).
  const sections = parseDocumentToSections(state.doc).filter((s) => s.subsections.length);
  sections.forEach((sec, i) => {
    const sid = `sec${i + 1}`, sub = sec.subsections[0];
    state.rows.notebook_sections.push({ id: sid, notebook_id: "note", order_index: i, kind: sec.kind });
    state.rows.notebook_subsections.push({ id: `sub${i + 1}`, section_id: sid, order_index: 0,
      floating_lines: cleanNoteLines(sub.solution).map((equation, k) => ({ lineId: `q${i + 1}-l${k + 1}`, equation, marks: 1 })) });
    state.rows.notebook_blocks.push({ id: `b${i + 1}`, section_id: sid, subsection_id: `sub${i + 1}`, kind: "problem", order_index: 0, content_ascii: cleanNoteLines(sub.problem).join("\n") });
  });
});

describe("AI Edit 50-question MCQ upload → View Questions → Add → Save", () => {
  it("arranges every question into its own question row with a solution", () => {
    expect(state.rows.notebook_subsections).toHaveLength(50);
    expect(state.rows.notebook_subsections.every((s) => s.floating_lines.length >= 2)).toBe(true);
  });

  it("finds all 50 questions with four options and the declared answer", async () => {
    const pv = await previewNote("note");
    expect(pv.issues).toEqual([]);
    expect(pv.skippedWorked).toBe(0);
    expect(pv.questions).toHaveLength(50);
    pv.questions.forEach((q, i) => {
      expect(q.n).toBe(i + 1);
      expect(q.options.map((o) => o.label)).toEqual(["A", "B", "C", "D"]);
      expect(q.answer).toBe(expected[i].answer);
      expect(plain(q.text)).toBe(plain(expected[i].stem));
      expect(plain(q.options.find((o) => o.label === q.answer)!.text)).toBe(plain(expected[i].options["ABCD".indexOf(expected[i].answer)]));
    });
    // A word before a fraction stays prose when the question is drawn.
    const drawn = renderToStaticMarkup(<>{renderMathInline(pv.questions[0].text, "q1")}</>);
    expect(drawn).toContain('data-math-kind="fraction"');
    expect(drawn).not.toContain('data-math-kind="superscript"');
    expect(markPaper(pv.questions, Object.fromEntries(pv.questions.map((q) => [q.n, q.answer!])))).toMatchObject({ correct: 50, total: 50 });
  });

  it("brings each question's own floating solution along", async () => {
    const pv = await previewNote("note");
    expect(pv.solutionsAttached).toBe(50);
    expect(pv.solutionsError).toBeNull();
    pv.questions.forEach((q, i) => {
      expect(q.solution).toMatchObject({ notebookId: "note", subsectionId: `sub${i + 1}` });
      expect(q.solution!.lines.length).toBe(expected[i].working.length);
    });
  });

  it("saves one paper of 50, and single questions can still be assigned and linked", async () => {
    const pv = await previewNote("note");
    await savePaper("subject", "note", pv.title, pv.questions);
    const paper = state.writes.find((w) => w.table === "academia_mcq_papers")!.value;
    expect(paper.questions).toHaveLength(50);
    expect(paper.questions.filter((q: any) => q.solution?.lines?.length).length).toBe(50);
    // Per-question Assign (NB-6) still copies one question with its options.
    await assignPaperToSession("session", { id: "paper", subject_id: "subject", title: pv.title, source_notebook_id: "note", questions: pv.questions }, [21]);
    const items = state.writes.find((w) => w.table === "academia_mcq_items")!.value;
    expect(items).toEqual([expect.objectContaining({ n: 21, answer: expected[20].answer })]);
    // Add to MCQ (NB-9) on question 21 keeps its floating solution.
    const linked = withActivityLink(pv.questions, 21, { activity_id: "act", sides: ["practice"], created_by: "teacher", created_at: "now" });
    expect(linked[20].solution).toEqual(pv.questions[20].solution);
    expect(linked[20].activityLink?.activity_id).toBe("act");
  });
});

describe("the AI Edit text → note conversion keeps MCQ answers and options", () => {
  it("keeps 'Answer: C' (it used to become a bare 'C')", () => {
    expect(sanitizePresentation("Answer: C")).toBe("Answer: C");
    expect(sanitizePresentation("Answer: x = 4")).toBe("x = 4");
    expect(sanitizePresentation("Solution: x = 4")).toBe("x = 4");
  });
  it("keeps 'Correct Answer: A. 3/4' on one line", () => {
    const nodes = aiTextToNodes("Correct Answer: A. 3/4");
    expect(nodes).toHaveLength(1);
    expect(nodes[0].type).toBe("paragraph");
  });
  it("keeps '(A) 1/2' as an option, never a power", () => {
    const json = JSON.stringify(aiTextToNodes("(A) 1/2\nB) 2/3"));
    expect(json).not.toContain(")^");
    expect(json).toContain('"text":"(A) "');
    expect(json).toContain('"text":"B) "');
  });
  it("matches a solution only to the same question", () => {
    const rows = { sections: [], subsections: [{ id: "s1", floating_lines: [{ equation: "x = 2" }] }], blocks: [{ subsection_id: "s1", kind: "problem", content_ascii: "Solve 2x = 4\nA. 1\nB. 2\nCorrect Answer: B" }] };
    const q = (text: string) => ({ n: 1, text, options: [], answer: "B" });
    expect(matchLessonSolutions([q("Solve 2x = 4")], rows, "n").attached).toBe(1);
    expect(matchLessonSolutions([q("Solve 3x = 9")], rows, "n").attached).toBe(0);
  });
});

describe("the stored question row keeps the declared answer", () => {
  it("cleanNoteLines keeps 'Answer: C' but still strips labels", () => {
    expect(cleanNoteLines("Simplify 2/4\nA. 1/2\nB. 1/4\nAnswer: A")).toEqual(["Simplify 2/4", "A. 1/2", "B. 1/4", "Answer: A"]);
    expect(cleanNoteLines("Answer: x = 4\nSolution: 2x = 8")).toEqual(["x = 4", "2x = 8"]);
  });
});
