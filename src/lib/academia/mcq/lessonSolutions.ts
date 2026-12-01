// AI Edit → MCQ paper: carry each question's Floating Numbers solution along.
//
// A lesson note arranged by AI Edit keeps every multiple-choice question in its
// own question row (notebook_subsections) with its worked Solution's Floating
// Numbers lines. "View Questions → Add" copies the questions from the note's
// document; this reads the same note's question rows and attaches the matching
// solution to each copied question, so a 50-question paper arrives with its
// solutions instead of needing 50 separate "Link solution" steps.
//
// Read only: nothing in the lesson note is changed.
import { parseInlineMcq } from "@/lib/lessonnotes/inlineMcq";
import { linesForQuestion } from "@/lib/academia/adventurePlay";
import { loadNotebookStructureRows, type StructureClient, type StructureRows } from "@/lib/lessonnotes/loadNotebookStructure";
import type { McqQuestion, McqSolution } from "./core";

/** Compare question stems across the document and its stored question rows. */
export function stemKey(text: string): string {
  return String(text ?? "")
    .replace(/\\(?:frac|dfrac|tfrac)\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, "$1/$2")
    .replace(/\\[a-zA-Z]+/g, " ")
    .toLowerCase()
    .replace(/^\s*(?:question|q)\s*\d{1,3}\s*[.:)]?\s*/, "")
    .replace(/^\s*\(?\d{1,3}[.)]\s+/, "")
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

const problemStem = (source: string): string => {
  const parsed = parseInlineMcq(source)
    ?? parseInlineMcq(source.replace(/\\n(?=\s|[A-F]\s*[.):–—-]|\([A-F]\)|(?:correct\s+)?(?:answer|option)\b)/gi, "\n"));
  if (parsed) return parsed.text;
  // No options in the row: the stem is everything before the first option.
  return source.split("\n").filter((l) => !/^\s*\(?[A-F][.):]\s/.test(l)).slice(0, 3).join(" ");
};

/** Attach the Floating Numbers solution of each matching question row. */
export function matchLessonSolutions(
  questions: McqQuestion[],
  rows: StructureRows,
  notebookId: string,
): { questions: McqQuestion[]; attached: number } {
  const problems = new Map<string, string[]>();
  for (const b of rows.blocks) {
    if (b.kind !== "problem" || !b.subsection_id) continue;
    const id = String(b.subsection_id);
    problems.set(id, [...(problems.get(id) ?? []), String(b.content_ascii ?? "")]);
  }
  // Same stem may appear twice (repeated questions): keep document order.
  const byStem = new Map<string, McqSolution[]>();
  for (const sub of rows.subsections) {
    const id = String(sub.id);
    const source = (problems.get(id) ?? []).join("\n");
    if (!source.trim()) continue;
    const lines = linesForQuestion(sub.floating_lines, null);
    if (!lines.length) continue;
    const key = stemKey(problemStem(source));
    if (!key) continue;
    byStem.set(key, [...(byStem.get(key) ?? []), { lines, notebookId, subsectionId: id, questionText: problemStem(source) }]);
  }
  let attached = 0;
  const out = questions.map((q) => {
    if (q.solution) return q;
    const list = byStem.get(stemKey(q.text));
    const solution = list?.shift();
    if (!solution) return q;
    attached++;
    return { ...q, solution };
  });
  return { questions: out, attached };
}

/** Load the note's question rows and attach solutions. A read failure leaves the questions as they were. */
export async function attachLessonSolutions(
  client: StructureClient,
  notebookId: string,
  questions: McqQuestion[],
): Promise<{ questions: McqQuestion[]; attached: number; error?: string }> {
  try {
    const rows = await loadNotebookStructureRows(client, notebookId);
    return matchLessonSolutions(questions, rows, notebookId);
  } catch (e) {
    return { questions, attached: 0, error: (e as Error).message || "The lesson's solutions could not be read." };
  }
}
