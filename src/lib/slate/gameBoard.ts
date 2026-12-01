// Game Play reuses the EXISTING Smartboard / Floating Numbers engine.
//
// A Game question is a Lesson Note question. To reach the student board it
// needs exactly what every other student board needs: a compiled question
// payload and its answer key. So the teacher's Game keeps one hidden
// `kind = 'game'` assessment per Game question, compiled by the SAME compiler
// the class assignment uses. Nothing here marks, renders or re-authors
// mathematics — the Game only points the board at the right question.

import { supabase } from "@/integrations/supabase/client";
import { db } from "@/lib/db/scope";
import {
  compileSectionQuestions,
  type AnswerKeyLine,
  type QuestionPayload,
} from "@/lib/assessments/createAssessment";
import {
  buildAssessmentBoardSource,
  type AssessmentBoardSource,
} from "@/lib/assessments/assessmentBoardSource";
import { ensureTestClass } from "@/lib/floating/testBoard";
import { questionTimer, type FloatingLine, type FloatingVault } from "@/lib/lessonnotes/floatingCompile";
import { alignGameLineMeta } from "./gameLineMeta";
import { listGameQuestions, type GameQuestion } from "./gameQuestions";

export const GAME_ASSESSMENT_KIND = "game";

export interface GameQuestionBoard {
  /** slate_game_questions row id. */
  questionRowId: string;
  subsectionId: string;
  notebookId: string;
  /** The hidden per-class assessment the student board reads. */
  assessmentId: string;
  /** The board's question id (canonical lesson beat id). */
  boardQuestionId: string;
  title: string;
  questionText: string;
  totalMarks: number;
  boardSource: AssessmentBoardSource;
  /** Seconds for the whole question, from Floating Numbers. Null = no timer. */
  questionTimerSeconds: number | null;
  /** Per-line time from Floating Numbers — this is what creates the hourglass. */
  lineTimers: (number | null)[];
  /** Board line ids in Game Line order (Game Line N = lineIds[N - 1]). */
  lineIds: string[];
  /** null means a legacy line that has never saved Floating Numbers-owned Vault data. */
  lineVaults: (FloatingVault[] | null)[];
  lineMarks: number[];
  /** Teaching note per line — revealed only after that line's mark. */
  lineNotes: (string | null)[];
  /** True only for an authored standalone note line with no equation/chips. */
  lineNoteOnly: boolean[];
  /** Whether the student has any Floating Numbers to interact with on the line. */
  lineHasFloatingNumbers: boolean[];
}

const beatIdFor = (subsectionId: string) => `${subsectionId}-q`;

/**
 * Why a compiled question cannot be played, or null when it can. A Game must
 * never open a question with an empty scroll or no solving lines — that is a
 * broken game, not a question. The reason is shown instead.
 */
export const unplayableReason = (question: Pick<QuestionPayload, "questionText" | "lines" | "objects">): string | null => {
  const hasText = !!String(question.questionText ?? "").trim();
  const hasPicture = (question.objects ?? []).length > 0;
  if (!hasText && !hasPicture) return "Its question text is missing.";
  if (!question.lines?.length) return "It has no solution lines with Floating Numbers.";
  if (!question.lines.some((line) => line.noteOnly !== true && (line.chips?.length ?? 0) > 0)) {
    return "None of its solution lines has Floating Numbers.";
  }
  return null;
};

const unplayable = new Map<string, string>();
/** The reason the last compile/read left this question out of the Game, if any. */
export const unplayableReasonFor = (subsectionId: string | null | undefined): string | null =>
  (subsectionId && unplayable.get(subsectionId)) || null;

/** The exact message Play shows instead of a broken game. */
export const unplayableMessage = (reason: string | null) =>
  `This question could not be prepared for Play. ${reason ?? "It is not ready in the Game yet."} Ask the teacher to check it in Floating Numbers and assign it again.`;

export type PinnedQuestion = { question: QuestionPayload; answerKey: AnswerKeyLine[] };

/**
 * Academia: a card's Practice is a saved copy of the question taken when it
 * was assigned (its own assessment). Play must show THAT question — not
 * whatever the lesson-note row holds today. A note edited after assigning
 * reuses its question rows, so compiling the row again gave Play a different
 * question (another question's line, no question text). Newest card wins.
 */
export const pickPinnedQuestions = (input: {
  cards: { subsection_id: string | null; assessment_id: string | null; created_at?: string | null }[];
  assessments: { id: string; questions: QuestionPayload[] | null }[];
  answerKeys: { assessment_id: string; lines: AnswerKeyLine[] | null }[];
}): Map<string, PinnedQuestion> => {
  const byId = new Map(input.assessments.map((row) => [row.id, row]));
  const keys = new Map(input.answerKeys.map((row) => [row.assessment_id, row.lines ?? []]));
  const out = new Map<string, PinnedQuestion>();
  const cards = [...input.cards].sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")));
  for (const card of cards) {
    if (!card.subsection_id || !card.assessment_id || out.has(card.subsection_id)) continue;
    const questions = byId.get(card.assessment_id)?.questions ?? [];
    const question = questions.find((row) => row.id === card.subsection_id) ?? (questions.length === 1 ? questions[0] : undefined);
    if (!question || unplayableReason(question)) continue;
    const answerKey = (keys.get(card.assessment_id) ?? []).filter((line) => line.questionId === question.id);
    if (answerKey.length === 0) continue;
    out.set(card.subsection_id, { question, answerKey });
  }
  return out;
};

const loadPinnedQuestions = async (
  classId: string,
  gameId: string,
  subsectionIds: string[],
): Promise<Map<string, PinnedQuestion>> => {
  if (subsectionIds.length === 0) return new Map();
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const client = db() as any;
    const { data: cards, error } = await client
      .from("academia_activities")
      .select("subsection_id, assessment_id, created_at")
      .eq("class_id", classId)
      .eq("game_id", gameId)
      .in("subsection_id", subsectionIds);
    if (error || !cards?.length) return new Map();
    const ids = [...new Set((cards as { assessment_id: string | null }[]).map((c) => c.assessment_id).filter(Boolean))] as string[];
    if (ids.length === 0) return new Map();
    const [{ data: assessments }, { data: answerKeys }] = await Promise.all([
      client.from("assessments").select("id, questions").in("id", ids),
      client.from("assessment_answer_keys").select("assessment_id, lines").in("assessment_id", ids),
    ]);
    return pickPinnedQuestions({ cards, assessments: assessments ?? [], answerKeys: answerKeys ?? [] });
  } catch {
    return new Map();
  }
};

/** One Game board from one compiled question. Pure: the question text the
 *  board shows is the compiled question's own, falling back to the live row. */
export const gameBoardFor = (input: {
  q: GameQuestion;
  assessmentId: string;
  title: string;
  question: QuestionPayload;
}): GameQuestionBoard => {
  const questionText = (String(input.question.questionText ?? "").trim() || input.q.questionText).trim();
  const question: QuestionPayload = { ...input.question, questionText };
  return {
    questionRowId: input.q.id,
    subsectionId: input.q.subsectionId,
    notebookId: input.q.notebookId,
    assessmentId: input.assessmentId,
    boardQuestionId: question.id,
    title: input.title,
    questionText,
    totalMarks: question.lines.reduce((sum, line) => sum + (Number(line.marks) || 0), 0),
    boardSource: sourceFor(input.assessmentId, input.title, question),
    questionTimerSeconds: questionTimer(input.q.scoring),
    ...alignGameLineMeta(question.lines, input.q.lines as FloatingLine[]),
    lineIds: question.lines.map((line) => line.lineId),
    lineMarks: question.lines.map((line) => Number(line.marks) || 0),
    lineNotes: question.lines.map((line) => line.note?.trim() || null),
    lineNoteOnly: question.lines.map((line) => line.noteOnly === true),
    lineHasFloatingNumbers: question.lines.map((line) => line.noteOnly !== true && line.chips.length > 0),
  };
};

const sourceFor = (assessmentId: string, title: string, question: QuestionPayload) =>
  buildAssessmentBoardSource({ id: assessmentId, title, questions: [question] });

const sectionOf = async (subsectionId: string): Promise<string | null> => {
  const { data } = await supabase
    .from("notebook_subsections")
    .select("section_id")
    .eq("id", subsectionId)
    .maybeSingle();
  return ((data as { section_id?: string } | null)?.section_id ?? null) as string | null;
};

/**
 * Teacher side. Compiles every Game question into a hidden class assessment so
 * the student board (and the teacher's own Play/Test sitting) can open it.
 * Idempotent: an existing row for the same question is refreshed in place, so
 * changes made in Floating Numbers reach the Game automatically.
 *
 * `classId` omitted → the teacher's private Floating-Number test class, which
 * is what Play from the Game Board uses.
 */
export const ensureGameBoards = async (params: {
  gameId: string;
  classId?: string | null;
  /**
   * Which question collection to compile. Defaults to `classId`'s own
   * collection; pass null to compile the Game's unscoped legacy pool into the
   * teacher's private test class.
   */
  questionClassId?: string | null;
  questions?: GameQuestion[];
}): Promise<GameQuestionBoard[]> => {
  const { data: userData } = await supabase.auth.getUser();
  const uid = userData.user?.id;
  if (!uid) throw new Error("not_authenticated");

  const classId = params.classId || (await ensureTestClass(uid));
  // Questions belong to this Class + Game playable instance only.
  const questionScope =
    params.questionClassId !== undefined ? params.questionClassId : params.classId ?? null;
  const questions = params.questions ?? (await listGameQuestions(params.gameId, questionScope));
  if (questions.length === 0) return [];
  const out: GameQuestionBoard[] = [];

  const pinned = await loadPinnedQuestions(classId, params.gameId, questions.map((q) => q.subsectionId));

  for (const q of questions) {
    const boardQuestionId = beatIdFor(q.subsectionId);
    let question: QuestionPayload;
    let answerKey: AnswerKeyLine[];
    let sectionId: string | null = null;
    const pin = pinned.get(q.subsectionId);
    if (pin) {
      question = { ...pin.question, id: boardQuestionId };
      answerKey = pin.answerKey.map((line) => ({ ...line, questionId: boardQuestionId }));
      sectionId = await sectionOf(q.subsectionId);
    } else {
      sectionId = await sectionOf(q.subsectionId);
      if (!sectionId) {
        unplayable.set(q.subsectionId, "Its lesson-note question no longer exists.");
        continue;
      }
      const compiled = await compileSectionQuestions(sectionId, q.subsectionId);
      const compiledQuestion = compiled.questions.find((row) => row.id === q.subsectionId);
      if (!compiledQuestion) {
        unplayable.set(q.subsectionId, "It has no solution lines with Floating Numbers.");
        continue;
      }
      question = { ...compiledQuestion, id: boardQuestionId };
      answerKey = compiled.answerKey
        .filter((line) => line.questionId === q.subsectionId)
        .map((line) => ({ ...line, questionId: boardQuestionId }));
    }
    question = { ...question, questionText: (String(question.questionText ?? "").trim() || q.questionText).trim() };
    const reason = unplayableReason(question);
    if (reason) {
      // Never hand the student a broken game: leave it out and say why.
      unplayable.set(q.subsectionId, reason);
      continue;
    }
    unplayable.delete(q.subsectionId);
    const total = question.lines.reduce((sum, line) => sum + (Number(line.marks) || 0), 0);
    const title = question.questionText.slice(0, 60) || `Game question ${q.position + 1}`;

    const { data: existing } = await supabase
      .from("assessments")
      .select("id")
      .eq("class_id", classId)
      .eq("kind", GAME_ASSESSMENT_KIND)
      .eq("question_key", q.subsectionId)
      .maybeSingle();

    let assessmentId = (existing as { id?: string } | null)?.id ?? null;
    const payload = {
      notebook_id: q.notebookId,
      ...(sectionId ? { section_id: sectionId } : {}),
      title,
      total_marks: total,
      questions: [question] as never,
      // Kept out of every Assignment list: those all filter on unassigned_at.
      unassigned_at: new Date().toISOString(),
    };

    if (assessmentId) {
      await supabase.from("assessments").update(payload as never).eq("id", assessmentId);
    } else {
      const { data: created, error } = await supabase
        .from("assessments")
        .insert({
          class_id: classId,
          owner_id: uid,
          question_key: q.subsectionId,
          kind: GAME_ASSESSMENT_KIND,
          score_label: q.scoring.label || "Marks",
          ...payload,
        } as never)
        .select("id")
        .single();
      if (error || !created) continue;
      assessmentId = (created as { id: string }).id;
    }

    await supabase
      .from("assessment_answer_keys")
      .upsert({ assessment_id: assessmentId, lines: answerKey as never }, { onConflict: "assessment_id" });

    out.push(gameBoardFor({ q, assessmentId, title, question }));
  }

  return out;
};

/**
 * Student side. Reads the hidden Game assessments the teacher already built —
 * a student never compiles a lesson note.
 */
export const loadGameBoards = async (params: {
  gameId: string;
  classId: string;
  questionClassId?: string | null;
}): Promise<GameQuestionBoard[]> => {
  const questions = await listGameQuestions(
    params.gameId,
    params.questionClassId !== undefined ? params.questionClassId : params.classId,
  );
  if (questions.length === 0) return [];

  const { data } = await db()
    .from("assessments")
    .select("id, title, questions, question_key, score_label")
    .eq("class_id", params.classId)
    .eq("kind", GAME_ASSESSMENT_KIND)
    .in("question_key", questions.map((q) => q.subsectionId));

  const rows = (data ?? []) as unknown as {
    id: string;
    title: string | null;
    questions: QuestionPayload[] | null;
    question_key: string;
  }[];
  const byKey = new Map(rows.map((row) => [row.question_key, row]));

  const out: GameQuestionBoard[] = [];
  for (const q of questions) {
    const row = byKey.get(q.subsectionId);
    const question = (row?.questions ?? [])[0];
    if (!row || !question) continue;
    const merged: QuestionPayload = { ...question, questionText: (String(question.questionText ?? "").trim() || q.questionText).trim() };
    const reason = unplayableReason(merged);
    if (reason) {
      unplayable.set(q.subsectionId, reason);
      continue;
    }
    unplayable.delete(q.subsectionId);
    const title = row.title ?? `Question ${q.position + 1}`;
    out.push(gameBoardFor({ q, assessmentId: row.id, title, question: merged }));
  }
  return out;
};
