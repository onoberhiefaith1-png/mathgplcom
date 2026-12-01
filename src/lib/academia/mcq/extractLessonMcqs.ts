import { isMcqAnswerLabel, parseInlineMcq } from "@/lib/lessonnotes/inlineMcq";
import { canonicaliseNumberLines } from "@/lib/lessonnotes/numberLineArt";
import { sessionMarkerAt } from "@/lib/lessonnotes/sessionArrange";
import { docToEntries, type McqIssue, type McqQuestion } from "./core";
import { withRichNodes } from "./richMcq";

const BARE_OPTION = /^\s*(?:\(?[A-F][.)]|\([A-F]\))\s*$/;
const OPTION_LINE = /^\s*(?:\(?[A-F][.)]|\([A-F]\))(?:\s|$)/;
/** Text of an option that is only a picture; its nodes draw the picture. */
export const FIGURE = "(figure)";

/** Read-only extraction: worked examples remain in the source notebook. */
export function extractLessonMcqs(doc: unknown): { questions: McqQuestion[]; issues: McqIssue[]; skippedWorked: number } {
  const questions: McqQuestion[] = [], issues: McqIssue[] = [];
  let skippedWorked = 0;
  let block: { n: number; body: string[]; working: string[]; inSolution: boolean; nodes: unknown[] } | null = null;
  const finish = () => {
    if (!block) return;
    const answers = [...block.body, ...block.working].filter(isMcqAnswerLabel);
    const ownAnswer = block.body.findIndex(isMcqAnswerLabel);
    const bare = ownAnswer < 0 ? block.body : block.body.slice(0, ownAnswer);
    // An option that is only a picture / diagram / table ("A." + the object)
    // still counts as an option; its nodes carry what it shows (NB-17).
    const pictured = block.nodes.length > 0;
    const body = bare.map((line, i) => pictured && BARE_OPTION.test(line) && (i === bare.length - 1 || OPTION_LINE.test(bare[i + 1]) || isMcqAnswerLabel(bare[i + 1]))
      ? `${line.trim()} ${FIGURE}` : line);
    // Number lines travel as the standard drawing (one tick per label).
    const source = canonicaliseNumberLines([...body, ...(answers.length === 1 ? answers : [])].join("\n"));
    const optionLabels = [...body.join("\n").matchAll(/(?:^|\s)\(?([A-E])[.)](?:\s|$)/gi)];
    const mcq = answers.length === 1 ? parseInlineMcq(source) : null;
    // The approved note's own nodes travel with the question (NB-17), so a
    // matrix / table / diagram is drawn as it is in the lesson note.
    if (mcq) questions.push(withRichNodes({ n: questions.length + 1, ...mcq }, block.nodes));
    else if (optionLabels.length >= 2 || (optionLabels.length > 0 && answers.length > 0)) {
      issues.push({ n: block.n, message: !answers.length ? "has no correct answer" : answers.length > 1
        ? "has more than one declared answer" : "has incomplete, repeated, or unmatched options; review the supplied answer" });
    } else skippedWorked++;
    block = null;
  };
  const entries = docToEntries(doc);
  const lines = entries.flatMap((e) => (e.line == null ? [] : [e.line]));
  const nodesOf = entries.filter((e) => e.line != null).map((e) => e.nodes);
  // Objects with no text line (tables, diagrams, images) sit after line i.
  const objectsAfter = new Map<number, unknown[]>();
  { let i = -1; for (const e of entries) { if (e.line != null) i++; else objectsAfter.set(i, [...(objectsAfter.get(i) ?? []), ...e.nodes]); } }
  const keep = (nodes: unknown[]) => { if (block && !block.inSolution) for (const n of nodes) if (!block.nodes.includes(n)) block.nodes.push(n); };
  keep(objectsAfter.get(-1) ?? []);
  for (let index = 0; index < lines.length; index++) {
    const raw = lines[index];
    const marker = sessionMarkerAt(raw);
    const numbered = raw.trim().match(/^\(?(\d{1,3})[.)]\s+(\S.*)$/);
    const answerOffset = numbered ? lines.slice(index + 1).findIndex(isMcqAnswerLabel) : -1;
    const ahead = answerOffset < 0 ? [] : lines.slice(index + 1, index + 2 + answerOffset);
    const nextMcq = !!numbered && answerOffset >= 0 &&
      !ahead.some(line => /^\(?\d{1,3}[.)]\s+\S/.test(line.trim())) &&
      !!parseInlineMcq([numbered[2], ...ahead.filter(line => sessionMarkerAt(line)?.kind !== "solution")].join("\n"));
    if (marker?.kind === "question" || (numbered && (!block?.inSolution || nextMcq))) {
      finish();
      block = { n: marker?.n ?? Number(numbered![1]), body: [], working: [], inSolution: false, nodes: [] };
      const text = marker?.rest ?? numbered![2];
      if (text) block.body.push(text);
      keep(nodesOf[index]);
    } else if (marker?.kind === "solution") {
      if (block) { block.inSolution = true; if (marker.rest) block.working.push(marker.rest); }
    } else if (isMcqAnswerLabel(raw)) {
      if (block) (block.inSolution ? block.working : block.body).push(raw);
    } else if (marker?.kind === "label" || marker?.kind === "group") {
      finish();
    } else if (block) { (block.inSolution ? block.working : block.body).push(raw); keep(nodesOf[index]); }
    keep(objectsAfter.get(index) ?? []);
  }
  finish();
  return { questions, issues, skippedWorked };
}
