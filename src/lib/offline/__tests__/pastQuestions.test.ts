import { describe, expect, it } from "vitest";
import type { PackSchool } from "@/lib/offline/academiaStore";
import type { OfflinePaper } from "@/lib/offline/extendedActivities";
import { pastQuestionsResumeKey, resolvePastQuestionsResume, type PastQuestionsResume } from "@/lib/offline/pastQuestions";

const q = (n: number): OfflinePaper["questions"][number] => ({
  n, text: `Q${n}`, options: [{ label: "A", text: "A" }], answer: "A", solution: null,
});
const paper = (id: string, title: string, nums: number[], subject_id = "m1"): OfflinePaper => ({
  id, title, subject_id, questions: nums.map(q),
});

const emptyTopics: PackSchool["classes"][number]["subjects"][number]["topics"] = [];

const school: PackSchool = {
  id: "sch", name: "Math GPL Academy", schoolName: "Math GPL", description: null, classes: [
    {
      id: "y1", name: "Year 1", subjects: [
        { id: "m1", name: "Mathematics", topics: emptyTopics, papers: [paper("waec-y1", "WAEC 2023", [1, 2, 3])] },
        { id: "p1", name: "Physics", topics: emptyTopics, papers: [paper("phys-y1", "Physics 2023", [1], "p1")] },
      ],
    },
    {
      id: "y2", name: "Year 2", subjects: [
        { id: "m2", name: "Mathematics", topics: emptyTopics, papers: [paper("neco-y2", "NECO 2024", [1, 2])] },
      ],
    },
  ],
};

describe("pastQuestionsResumeKey", () => {
  it("is scoped to the school inside the existing per-user kv store", () => {
    expect(pastQuestionsResumeKey("sch")).toBe("pastQuestions:sch");
  });
});

describe("resolvePastQuestionsResume", () => {
  it("starts at the class list when there is no resume", () => {
    expect(resolvePastQuestionsResume(school, null)).toEqual({ k: "classes" });
    expect(resolvePastQuestionsResume(school, undefined)).toEqual({ k: "classes" });
  });

  it("does not roll Mathematics papers from Year 1 and Year 2 together", () => {
    const y1 = resolvePastQuestionsResume(school, { schoolId: "sch", classId: "y1", subjectId: "m1" });
    const y2 = resolvePastQuestionsResume(school, { schoolId: "sch", classId: "y2", subjectId: "m2" });
    expect(y1).toEqual({ k: "papers", classId: "y1", subjectId: "m1" });
    expect(y2).toEqual({ k: "papers", classId: "y2", subjectId: "m2" });
  });

  it("resumes at the saved class, subject, paper and question number", () => {
    const resume: PastQuestionsResume = { schoolId: "sch", classId: "y1", subjectId: "m1", paperId: "waec-y1", questionN: 3 };
    expect(resolvePastQuestionsResume(school, resume)).toEqual({
      k: "paper", classId: "y1", subjectId: "m1", paperId: "waec-y1", startN: 3,
    });
  });

  it("falls back to the papers list when the saved paper is gone", () => {
    const resume: PastQuestionsResume = { schoolId: "sch", classId: "y1", subjectId: "m1", paperId: "missing", questionN: 2 };
    expect(resolvePastQuestionsResume(school, resume)).toEqual({ k: "papers", classId: "y1", subjectId: "m1" });
  });

  it("falls back to that class's subjects when the saved subject is gone", () => {
    const resume: PastQuestionsResume = { schoolId: "sch", classId: "y1", subjectId: "gone", paperId: "waec-y1", questionN: 1 };
    expect(resolvePastQuestionsResume(school, resume)).toEqual({ k: "subjects", classId: "y1" });
  });

  it("falls back to the class list when the saved class is gone or the school does not match", () => {
    expect(resolvePastQuestionsResume(school, { schoolId: "sch", classId: "y9", subjectId: "m1" })).toEqual({ k: "classes" });
    expect(resolvePastQuestionsResume(school, { schoolId: "other", classId: "y1", subjectId: "m1" })).toEqual({ k: "classes" });
  });

  it("uses the first question when the saved question number is not in the paper", () => {
    const resume: PastQuestionsResume = { schoolId: "sch", classId: "y1", subjectId: "m1", paperId: "waec-y1", questionN: 99 };
    expect(resolvePastQuestionsResume(school, resume)).toEqual({
      k: "paper", classId: "y1", subjectId: "m1", paperId: "waec-y1", startN: 1,
    });
  });

  it("stops at the class's subjects when only a class has been chosen", () => {
    expect(resolvePastQuestionsResume(school, { schoolId: "sch", classId: "y2" })).toEqual({ k: "subjects", classId: "y2" });
  });
});
