import { getKv, setKv, type PackClass, type PackSchool, type PackSubject } from "@/lib/offline/academiaStore";
import type { OfflinePaper } from "@/lib/offline/extendedActivities";

/** Last Past Questions place for this school. Stored in the existing per-user kv store (account-scoped IndexedDB; the guest device DB when unsigned-in). No migration. */
export type PastQuestionsResume = {
  schoolId: string;
  classId: string;
  subjectId?: string | null;
  paperId?: string | null;
  /** The paper's question number (`n`), not its index. */
  questionN?: number | null;
};

export const pastQuestionsResumeKey = (schoolId: string) => `pastQuestions:${schoolId}`;

export type PastQuestionsStep =
  | { k: "classes" }
  | { k: "subjects"; classId: string }
  | { k: "papers"; classId: string; subjectId: string }
  | { k: "paper"; classId: string; subjectId: string; paperId: string; startN?: number };

export function findPastQuestionClass(school: PackSchool, classId: string): PackClass | null {
  return school.classes.find((c) => c.id === classId) ?? null;
}

export function findPastQuestionSubject(cls: PackClass, subjectId: string): PackSubject | null {
  return cls.subjects.find((s) => s.id === subjectId) ?? null;
}

export function findPastQuestionPaper(subject: PackSubject, paperId: string): OfflinePaper | null {
  return (subject.papers ?? []).find((p) => p.id === paperId) ?? null;
}

/**
 * Turn a saved resume into the screen the student should see. Stale class,
 * subject or paper ids fall back to the last still-valid step (never roll
 * subjects up across classes/years).
 */
export function resolvePastQuestionsResume(school: PackSchool, resume: PastQuestionsResume | null | undefined): PastQuestionsStep {
  if (!resume || resume.schoolId !== school.id) return { k: "classes" };
  const cls = findPastQuestionClass(school, resume.classId);
  if (!cls) return { k: "classes" };
  if (!resume.subjectId) return { k: "subjects", classId: cls.id };
  const subject = findPastQuestionSubject(cls, resume.subjectId);
  if (!subject) return { k: "subjects", classId: cls.id };
  if (!resume.paperId) return { k: "papers", classId: cls.id, subjectId: subject.id };
  const paper = findPastQuestionPaper(subject, resume.paperId);
  if (!paper) return { k: "papers", classId: cls.id, subjectId: subject.id };
  const startN = resume.questionN != null && paper.questions.some((q) => q.n === resume.questionN)
    ? resume.questionN
    : paper.questions[0]?.n;
  return { k: "paper", classId: cls.id, subjectId: subject.id, paperId: paper.id, startN };
}

export function loadPastQuestionsResume(schoolId: string): Promise<PastQuestionsResume | undefined> {
  return getKv<PastQuestionsResume>(pastQuestionsResumeKey(schoolId));
}

export function savePastQuestionsResume(resume: PastQuestionsResume): Promise<unknown> {
  return setKv(pastQuestionsResumeKey(resume.schoolId), resume);
}
