// THE assignment pipeline — single source of truth for
//   Lesson Note question ─► class assignment ─► adventure ─► progress bar.
//
// RULE 0 — A TICK IS PERMANENT.
// Every assignment is keyed on the question's `stable_key`, an identity that
// survives note edits, re-saves and re-generation. A tick can only be removed
// by the teacher explicitly un-ticking and confirming. Assign is idempotent:
// re-assigning a question that was previously removed revives the SAME row, so
// duplicates are impossible (a partial unique index enforces this in the
// database as well).

import { db } from "@/lib/db/scope";
import {
  compileSectionQuestions,
  compileQuestionSections,
  type AssessmentKind,
} from "@/lib/assessments/createAssessment";
import { ensureAssignment, archiveAssignment, autoArchiveExpired } from "@/lib/assignments/instances";

export interface QuestionRef {
  subsectionId: string | null;
  sectionId: string | null;
  questionKey: string | null;
}

/** Resolve the permanent identity of the question a teacher clicked. */
export async function resolveQuestionRef(subsectionId: string | null): Promise<QuestionRef> {
  if (!subsectionId) return { subsectionId: null, sectionId: null, questionKey: null };
  const { data: sub, error } = await db()
    .from("notebook_subsections")
    .select("section_id, notebook_sections(stable_key)")
    .eq("id", subsectionId)
    .maybeSingle();
  if (error) throw error;
  const sectionId = sub?.section_id ?? null;
  const section = sub?.notebook_sections as { stable_key?: string | null } | null | undefined;
  return {
    subsectionId,
    sectionId,
    questionKey: section?.stable_key ?? null,
  };
}

export interface AssignmentState {
  /** class_id → active assessment id */
  assignmentByClass: Map<string, string>;
}

/** Which classes currently hold this exact question, per target. */
export async function loadAssignmentState(
  notebookId: string,
  ref: QuestionRef,
): Promise<AssignmentState> {
  const assignmentByClass = new Map<string, string>();
  if (!notebookId || (!ref.questionKey && !ref.sectionId)) {
    return { assignmentByClass };
  }

  const query = () => {
    const rows = db().from("assessments")
      .select("id, class_id, assignment_id")
      .eq("notebook_id", notebookId)
      .neq("kind", "adventure")
      .is("unassigned_at", null);
    if (ref.questionKey && ref.sectionId) {
      return rows.or(`question_key.eq.${ref.questionKey},and(question_key.is.null,section_id.eq.${ref.sectionId})`);
    }
    return ref.questionKey ? rows.eq("question_key", ref.questionKey) :
      rows.is("question_key", null).eq("section_id", ref.sectionId!);
  };
  const first = await query();
  if (first.error) throw first.error;
  const candidates = first.data ?? [];
  const byClass = new Map<string, string[]>();
  for (const row of candidates) {
    if (!row.assignment_id) continue;
    const ids = byClass.get(row.class_id) ?? [];
    ids.push(row.assignment_id);
    byClass.set(row.class_id, ids);
  }
  const expired = await Promise.all([...byClass].map(([classId, ids]) => autoArchiveExpired(classId, [...new Set(ids)])));
  let assessments = candidates;
  if (expired.some(Boolean)) {
    const refreshed = await query();
    if (refreshed.error) throw refreshed.error;
    assessments = refreshed.data ?? [];
  }

  for (const row of assessments) assignmentByClass.set(row.class_id, row.id);
  return { assignmentByClass };
}

/** Ids of archived instances for a class — rows under them are history and
 *  must never be revived by a new assignment. */
async function archivedIds(classId: string): Promise<Set<string>> {
  const { data } = await (db().from("learning_assignments" as never) as any)
    .select("id")
    .eq("class_id", classId)
    .eq("status", "archived");
  return new Set(((data ?? []) as any[]).map((r) => r.id as string));
}

/** Find the one reusable row (active OR un-ticked) for this question. Rows that
 *  belong to an archived instance are skipped — they are permanent history. */
async function findAdventureRow(
  classId: string,
  notebookId: string,
  ref: QuestionRef,
): Promise<{ id: string } | null> {
  const [{ data }, archived] = await Promise.all([
    db()
      .from("class_adventure_notes")
      .select("id, section_id, question_key, unassigned_at, created_at, assignment_id")
      .eq("class_id", classId)
      .eq("notebook_id", notebookId)
      .order("created_at", { ascending: false }),
    archivedIds(classId),
  ]);
  const rows = ((data ?? []) as any[]).filter((r) => !archived.has(r.assignment_id));
  const hit =
    (ref.questionKey && rows.find((r) => r.question_key === ref.questionKey)) ||
    (ref.sectionId && rows.find((r) => !r.question_key && r.section_id === ref.sectionId));
  return hit ? { id: hit.id as string } : null;
}

/** Assign (or revive) a question to a class as an Adventure. Idempotent within
 *  one active learning-assignment instance. */
export async function assignAdventureQuestion(params: {
  classId: string;
  notebookId: string;
  ref: QuestionRef;
  gameId?: string | null;
  dueAt?: string | null;
}): Promise<string> {
  const { classId, notebookId, ref } = params;
  const { data: userData } = await db().auth.getUser();
  const uid = userData.user?.id;
  if (!uid) throw new Error("not_authenticated");
  if (!ref.sectionId) throw new Error("no_question");

  const { assignment } = await ensureAssignment({
    classId,
    notebookId,
    gameId: params.gameId ?? null,
    mode: "adventure",
    questionKeys: [ref.questionKey],
    dueAt: params.dueAt ?? null,
  });

  const existing = await findAdventureRow(classId, notebookId, ref);
  if (existing) {
    await db()
      .from("class_adventure_notes")
      .update({
        unassigned_at: null,
        section_id: ref.sectionId,
        question_key: ref.questionKey,
        assigned_by: uid,
        assignment_id: assignment.id,
        ...(params.dueAt !== undefined ? { due_at: params.dueAt } : {}),
      } as never)
      .eq("id", existing.id);
    return existing.id;
  }

  const { data: created, error } = await db()
    .from("class_adventure_notes")
    .insert({
      class_id: classId,
      notebook_id: notebookId,
      section_id: ref.sectionId,
      question_key: ref.questionKey,
      due_at: params.dueAt ?? null,
      assigned_by: uid,
      assignment_id: assignment.id,
    } as never)
    .select("id")
    .single();
  if (error || !created) throw new Error(error?.message ?? "adventure_assign_failed");
  return (created as any).id as string;
}

/** Soft-remove: the card leaves every dashboard, student progress survives.
 *  When the row belongs to a learning-assignment instance whose last active
 *  question this was, the whole instance is archived (read-only history). */
export async function unassignAdventureQuestion(id: string): Promise<void> {
  const { data: row } = await db()
    .from("class_adventure_notes")
    .select("id, assignment_id")
    .eq("id", id)
    .maybeSingle();
  await db()
    .from("class_adventure_notes")
    .update({ unassigned_at: new Date().toISOString() } as never)
    .eq("id", id);
  await archiveIfEmpty((row as any)?.assignment_id ?? null, "class_adventure_notes");
}

/** Archive the parent instance once none of its questions are active. */
async function archiveIfEmpty(
  assignmentId: string | null,
  childTable: "class_adventure_notes" | "assessments",
): Promise<void> {
  if (!assignmentId) return;
  const { data } = await (db().from(childTable) as any)
    .select("id")
    .eq("assignment_id", assignmentId)
    .is("unassigned_at", null)
    .limit(1);
  if (((data ?? []) as any[]).length === 0) {
    await archiveAssignment(assignmentId, "teacher");
  }
}


/** Assign (or revive) a question to a class as an Assignment. Idempotent
 *  within one active learning-assignment instance. */
export async function assignAssessmentQuestion(params: {
  classId: string;
  notebookId: string;
  ref: QuestionRef;
  kind: AssessmentKind;
  title: string;
  scoreLabel: string;
  /** Academia's explicit repeat Assign creates separate work/progress. */
  independentCopy?: boolean;
  gameId?: string | null;
  dueAt?: string | null;
}): Promise<string> {
  const { classId, notebookId } = params;
  const ref = params.independentCopy ? { ...params.ref, questionKey: crypto.randomUUID() } : params.ref;
  const { data: userData } = await db().auth.getUser();
  const uid = userData.user?.id;
  if (!uid) throw new Error("not_authenticated");
  if (!ref.sectionId) throw new Error("no_question");

  const sourceId = params.independentCopy ? ref.subsectionId : null;
  if (params.independentCopy && !sourceId) throw new Error("Select a saved question first.");
  const { questions, answerKey, total } = await compileSectionQuestions(ref.sectionId, sourceId ?? undefined);
  if (questions.length === 0) throw new Error("This question has no playable steps. Prepare its solution in Floating, then try assigning it again.");

  const { assignment } = await ensureAssignment({
    classId,
    notebookId,
    gameId: params.gameId ?? null,
    mode: "assignment",
    questionKeys: [ref.questionKey],
    title: params.title,
    dueAt: params.dueAt ?? null,
  });

  let hit;
  if (!params.independentCopy) {
    const [result, archived] = await Promise.all([
      db()
        .from("assessments")
        .select("id, section_id, question_key, created_at, assignment_id")
        .eq("class_id", classId)
        .eq("notebook_id", notebookId)
        .neq("kind", "adventure")
        .order("created_at", { ascending: false }),
      archivedIds(classId),
    ]);
    if (result.error) throw result.error;
    const rows = (result.data ?? []).filter((row) => !row.assignment_id || !archived.has(row.assignment_id));
    hit = (ref.questionKey && rows.find((row) => row.question_key === ref.questionKey)) ||
      rows.find((row) => !row.question_key && row.section_id === ref.sectionId);
  }

  if (hit) {
    // Reviving an assessment row for a DIFFERENT question means the old
    // boards/progress attached to this id belong to other content. Clear them
    // so no student ever reopens someone else's (or another question's) work.
    const changedQuestion = (hit.question_key ?? null) !== (ref.questionKey ?? null);
    if (changedQuestion) {
      await Promise.all([
        db().from("assessment_question_board_state").delete().eq("assessment_id", hit.id),
        db().from("assessment_board_state").delete().eq("assessment_id", hit.id),
        db().from("assessment_progress").delete().eq("assessment_id", hit.id),
      ]);
    }
    const { error: updateError } = await db()
      .from("assessments")
      .update({
        unassigned_at: null,
        section_id: ref.sectionId,
        question_key: ref.questionKey,
        kind: params.kind,
        title: params.title,
        score_label: params.scoreLabel,
        total_marks: total,
        questions: questions as never,
        assignment_id: assignment.id,
        ...(params.dueAt !== undefined ? { due_at: params.dueAt } : {}),
      } as never)
      .eq("id", hit.id).select("id").single();
    if (updateError) throw updateError;
    const { error: keyError } = await db()
      .from("assessment_answer_keys")
      .upsert({ assessment_id: hit.id, lines: answerKey as never } as never, { onConflict: "assessment_id" });
    if (keyError) throw keyError;
    return hit.id as string;
  }


  const { data: created, error } = await db()
    .from("assessments")
    .insert({
      class_id: classId,
      owner_id: uid,
      notebook_id: notebookId,
      section_id: ref.sectionId,
      question_key: ref.questionKey,
      kind: params.kind,
      title: params.title,
      score_label: params.scoreLabel,
      total_marks: total,
      questions: questions as never,
      assignment_id: assignment.id,
      due_at: params.dueAt ?? null,
    } as never)
    .select("id")
    .single();
  if (error || !created) throw new Error(error?.message ?? "create_failed");

  const { error: keyErr } = await db()
    .from("assessment_answer_keys")
    .insert({ assessment_id: (created as any).id, lines: answerKey as never } as never);
  if (keyErr) {
    await db().from("assessments").delete().eq("id", (created as any).id);
    throw new Error(keyErr.message);
  }
  return (created as any).id as string;
}

/** Soft-remove an Assignment. Progress rows are kept; the parent instance is
 *  archived once its last active question is removed. */
export async function unassignAssessmentQuestion(id: string): Promise<void> {
  const { data: row } = await db()
    .from("assessments")
    .select("id, assignment_id")
    .eq("id", id)
    .maybeSingle();
  await db()
    .from("assessments")
    .update({ unassigned_at: new Date().toISOString() } as never)
    .eq("id", id);
  await archiveIfEmpty((row as any)?.assignment_id ?? null, "assessments");
}


/** Recompile every progress-bar board of a class/notebook IN PLACE from the
 *  questions that are currently assigned. Never creates a second assessment,
 *  so re-linking or editing the note can't duplicate questions. */
export async function syncAdventureBoards(classId: string, notebookId: string): Promise<void> {
  const { data: boards } = await db()
    .from("class_game_boards")
    .select("id, assessment_id, question_keys")
    .eq("class_id", classId)
    .eq("notebook_id", notebookId);
  const list = (boards ?? []) as any[];
  if (list.length === 0) return;

  const { data: activeNotes } = await db()
    .from("class_adventure_notes")
    .select("section_id, question_key")
    .eq("class_id", classId)
    .eq("notebook_id", notebookId)
    .is("unassigned_at", null);
  const notes = (activeNotes ?? []) as any[];

  for (const b of list) {
    const keys: string[] = Array.isArray(b.question_keys) ? b.question_keys : [];
    const scoped = keys.length
      ? notes.filter((n) => n.question_key && keys.includes(n.question_key))
      : notes;
    const sectionIds = scoped.map((n) => n.section_id).filter(Boolean) as string[];
    const compiled = await compileQuestionSections(sectionIds);

    await db()
      .from("assessments")
      .update({
        total_marks: compiled.total,
        questions: compiled.questions as never,
      } as never)
      .eq("id", b.assessment_id);
    await db().from("assessment_answer_keys").delete().eq("assessment_id", b.assessment_id);
    if (compiled.answerKey.length) {
      await db()
        .from("assessment_answer_keys")
        .insert({ assessment_id: b.assessment_id, lines: compiled.answerKey as never } as never);
    }
    await db()
      .from("class_game_boards")
      .update({ required_marks: compiled.total } as never)
      .eq("id", b.id);
  }
}
