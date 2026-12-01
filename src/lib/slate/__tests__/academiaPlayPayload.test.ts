// NB-7: a question that shows on the Smartboard / Practice must reach Play
// intact — question text, every solution line as a Game line — and must never
// be swapped for another question or opened as a broken game.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AnswerKeyLine, QuestionPayload } from "@/lib/assessments/createAssessment";
import type { GameQuestion } from "../gameQuestions";

type Row = Record<string, any>;
const store: Record<string, Row[]> = {};
let compiled: Record<string, { questions: QuestionPayload[]; answerKey: AnswerKeyLine[] }> = {};
let liveQuestions: GameQuestion[] = [];
let nextId = 0;

function query(table: string) {
  const filters: ((row: Row) => boolean)[] = [];
  let op: { kind: "select" | "insert" | "update" | "upsert"; value?: any } = { kind: "select" };
  const rows = () => (store[table] ??= []);
  const run = () => {
    if (op.kind === "insert") {
      const row = { id: `a${++nextId}`, ...op.value };
      rows().push(row);
      return [row];
    }
    if (op.kind === "upsert") {
      const list = rows();
      const at = list.findIndex((row) => row.assessment_id === op.value.assessment_id);
      if (at >= 0) list[at] = op.value; else list.push(op.value);
      return [op.value];
    }
    const hit = rows().filter((row) => filters.every((f) => f(row)));
    if (op.kind === "update") hit.forEach((row) => Object.assign(row, op.value));
    return hit;
  };
  const chain: any = {
    select: () => chain,
    eq: (k: string, v: unknown) => (filters.push((row) => row[k] === v), chain),
    in: (k: string, v: unknown[]) => (filters.push((row) => v.includes(row[k])), chain),
    order: () => chain,
    insert: (value: any) => ((op = { kind: "insert", value }), chain),
    update: (value: any) => ((op = { kind: "update", value }), chain),
    upsert: (value: any) => ((op = { kind: "upsert", value }), chain),
    maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
    single: async () => ({ data: run()[0] ?? null, error: null }),
    then: (ok: any, bad: any) => Promise.resolve({ data: run(), error: null }).then(ok, bad),
  };
  return chain;
}
const client = { from: query, auth: { getUser: async () => ({ data: { user: { id: "teacher" } } }) } };

vi.mock("@/integrations/supabase/client", () => ({ supabase: client }));
vi.mock("@/lib/db/scope", () => ({ db: () => client }));
vi.mock("@/lib/floating/testBoard", () => ({ ensureTestClass: async () => "test-class" }));
vi.mock("../gameQuestions", () => ({ listGameQuestions: async () => liveQuestions }));
vi.mock("@/lib/assessments/createAssessment", () => ({
  compileSectionQuestions: async (_section: string, subsectionId: string) =>
    compiled[subsectionId] ?? { questions: [], answerKey: [] },
}));

const {
  ensureGameBoards, loadGameBoards, pickPinnedQuestions, unplayableReason, unplayableReasonFor, unplayableMessage,
} = await import("../gameBoard");
const { boardsForActivity, resolveCardSubsection, CARD_NOT_READ } = await import("@/lib/academia/prepareQuestionGame");

/** A question as the compiler builds it from a lesson note. */
function compile(id: string, questionText: string, lines: { eq: string; chips: string[]; marks: number }[], extra: Partial<QuestionPayload> = {}) {
  return {
    questions: [{
      id, questionText, ...extra,
      lines: lines.map((line, i) => ({ lineId: `${id}-l${i + 1}`, chips: line.chips, marks: line.marks, containers: [] })),
    }] as QuestionPayload[],
    answerKey: lines.map((line, i) => ({ questionId: id, lineId: `${id}-l${i + 1}`, tokens: line.chips, equationAscii: line.eq })),
  };
}
function gameQuestion(subsectionId: string, questionText: string, lineCount: number): GameQuestion {
  return {
    id: `row-${subsectionId}`, gameId: "royal", classId: "academia", position: 0, notebookId: "note", subsectionId, questionText,
    lines: Array.from({ length: lineCount }, (_, i) => ({ lineId: `${subsectionId}-l${i + 1}`, equation: "", fillers: [], containers: [], arrangement: [], marks: 1 })) as any,
    scoring: { label: "Marks" } as any, totalMarks: 0,
  };
}
const card = (subsection_id: string, assessment_id: string, created_at = "2026-11-30T10:00:00Z") =>
  ({ id: `card-${assessment_id}`, class_id: "academia", game_id: "royal", subsection_id, assessment_id, created_at });

/** The hidden Game assessment's question — what the student board opens. */
const gameQuestionStored = (): QuestionPayload =>
  (store.assessments ?? []).find((row) => row.kind === "game")!.questions[0];

const EXACT = "If y = 5√x, find y at x = 4";
const exactLines = [
  { eq: "y = 5√4", chips: ["y", "=", "5", "√4"], marks: 1 },
  { eq: "y = 5 × 2", chips: ["y", "=", "5", "×", "2"], marks: 1 },
  { eq: "y = 10", chips: ["y", "=", "10"], marks: 2 },
];

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k];
  store.notebook_subsections = [{ id: "dv", section_id: "direct-variation" }, { id: "s2", section_id: "sec" }];
  compiled = {};
  liveQuestions = [];
});

describe("Academia question → Play game payload (NB-7)", () => {
  it("carries the exact question, its text and every solution line into the Game", async () => {
    compiled.dv = compile("dv", EXACT, exactLines);
    liveQuestions = [gameQuestion("dv", EXACT, 3)];
    const [board] = await ensureGameBoards({ gameId: "royal", classId: "academia" });
    expect(board.questionText).toBe(EXACT);
    expect(board.lineIds).toHaveLength(3);
    expect(board.totalMarks).toBe(4);
    expect(board.lineHasFloatingNumbers).toEqual([true, true, true]);
    expect(gameQuestionStored().lines.map((l) => l.chips)).toEqual(exactLines.map((l) => l.chips));
    // The student side reads the same payload back.
    const [student] = await loadGameBoards({ gameId: "royal", classId: "academia" });
    expect(student.questionText).toBe(EXACT);
    expect(student.lineIds).toEqual(board.lineIds);
    const key = store.assessment_answer_keys[0].lines as AnswerKeyLine[];
    expect(key.map((l) => l.equationAscii)).toEqual(["y = 5√4", "y = 5 × 2", "y = 10"]);
  });

  it("plays the card's Practice snapshot, not a lesson-note row that drifted to another question", async () => {
    // The live row now compiles as an unrelated one-line question with no text.
    compiled.dv = compile("dv", "", [{ eq: "y = 3x²", chips: ["y", "3x²", "=", "y"], marks: 1 }]);
    liveQuestions = [gameQuestion("dv", "", 1)];
    const snapshot = compile("dv", EXACT, exactLines);
    store.academia_activities = [card("dv", "practice-1")];
    store.assessments = [{ id: "practice-1", questions: snapshot.questions }];
    store.assessment_answer_keys = [{ assessment_id: "practice-1", lines: snapshot.answerKey }];
    const [board] = await ensureGameBoards({ gameId: "royal", classId: "academia" });
    expect(board.questionText).toBe(EXACT);
    expect(board.lineIds).toHaveLength(3);
    expect(gameQuestionStored().questionText).toBe(EXACT);
    expect(JSON.stringify(gameQuestionStored())).not.toContain("3x²");
    expect(JSON.stringify(store.assessment_answer_keys.find((k) => k.assessment_id !== "practice-1"))).not.toContain("3x²");
  });

  it("fills an empty compiled question text from the lesson note", async () => {
    compiled.dv = compile("dv", "  ", exactLines);
    liveQuestions = [gameQuestion("dv", EXACT, 3)];
    const [board] = await ensureGameBoards({ gameId: "royal", classId: "academia" });
    expect(board.questionText).toBe(EXACT);
    expect(gameQuestionStored().questionText).toBe(EXACT);
    expect(board.boardSource.beats[0].content).toBe(EXACT);
  });

  it.each([
    ["sqrt", "Find √49 + √16", [{ eq: "= 7 + 4", chips: ["=", "7", "+", "4"], marks: 1 }, { eq: "= 11", chips: ["=", "11"], marks: 1 }], {}],
    ["fraction", "Simplify 3/4 + 1/8", [{ eq: "= 6/8 + 1/8", chips: ["=", "6/8", "+", "1/8"], marks: 1 }, { eq: "= 7/8", chips: ["=", "7/8"], marks: 1 }], {}],
    ["power", "If y = 3x², find y at x = 2", [{ eq: "y = 3(2)²", chips: ["y", "=", "3", "(2)²"], marks: 1 }, { eq: "y = 12", chips: ["y", "=", "12"], marks: 1 }], {}],
    ["mcq", "What is 2 + 2?", [{ eq: "B", chips: ["A", "B", "C", "D"], marks: 1 }], { mcq: { text: "What is 2 + 2?", options: [], answer: "B" } as any }],
  ])("%s question reaches Play intact", async (_kind, text, lines, extra) => {
    compiled.s2 = compile("s2", text, lines, extra);
    liveQuestions = [gameQuestion("s2", text, lines.length)];
    const [board] = await ensureGameBoards({ gameId: "royal", classId: "academia" });
    expect(board.questionText).toBe(text);
    expect(board.lineIds).toHaveLength(lines.length);
    expect(gameQuestionStored().lines.map((l) => l.chips)).toEqual(lines.map((l) => l.chips));
  });

  it("never builds a broken game: no lines → left out with a clear reason", async () => {
    compiled.dv = compile("dv", EXACT, []);
    liveQuestions = [gameQuestion("dv", EXACT, 0)];
    expect(await ensureGameBoards({ gameId: "royal", classId: "academia" })).toEqual([]);
    expect(unplayableReasonFor("dv")).toMatch(/solution lines/);
    expect(unplayableMessage(unplayableReasonFor("dv"))).toMatch(/could not be prepared for Play/);
  });

  it("explains a missing question text and lines without Floating Numbers", () => {
    expect(unplayableReason({ questionText: "", lines: [{ lineId: "a", chips: ["1"], marks: 1, containers: [] }] })).toMatch(/text is missing/);
    expect(unplayableReason({ questionText: EXACT, lines: [{ lineId: "a", chips: [], marks: 1, containers: [] }] })).toMatch(/Floating Numbers/);
    expect(unplayableReason(compile("dv", EXACT, exactLines).questions[0])).toBeNull();
  });

  it("the newest card's snapshot wins", () => {
    const old = compile("dv", "old", exactLines);
    const fresh = compile("dv", EXACT, exactLines);
    const pins = pickPinnedQuestions({
      cards: [card("dv", "old", "2026-11-01T00:00:00Z"), card("dv", "new", "2026-11-30T00:00:00Z")],
      assessments: [{ id: "old", questions: old.questions }, { id: "new", questions: fresh.questions }],
      answerKeys: [{ assessment_id: "old", lines: old.answerKey }, { assessment_id: "new", lines: fresh.answerKey }],
    });
    expect(pins.get("dv")?.question.questionText).toBe(EXACT);
  });
});

describe("Play never opens another question (NB-7)", () => {
  it("no named question → no board, instead of the first board of the Game", () => {
    expect(boardsForActivity([{ subsectionId: "other" }], null)).toEqual([]);
  });

  it("finds the card's question from its Practice copy when the card row cannot be read", async () => {
    const id = await resolveCardSubsection("card", {
      loadCard: async () => { throw new Error("rls"); },
      enter: async () => ({ assessment_id: "practice-1" }),
      practiceQuestionIds: async () => ["dv"],
    });
    expect(id).toBe("dv");
  });

  it("says so clearly when the card's question cannot be found", async () => {
    await expect(resolveCardSubsection("card", {
      loadCard: async () => null,
      enter: async () => null,
      practiceQuestionIds: async () => [],
    })).rejects.toThrow(CARD_NOT_READ);
  });
});
