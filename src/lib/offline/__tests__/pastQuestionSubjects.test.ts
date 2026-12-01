import { describe, expect, it } from "vitest";
import type { PackSchool } from "@/lib/offline/academiaStore";
import type { OfflinePaper } from "@/lib/offline/extendedActivities";
import { normalizeSubjectKey, rollupPastQuestionSubjects } from "@/lib/offline/pastQuestionSubjects";

const paper = (id: string, title: string, subject_id = "math"): OfflinePaper => ({
  id, title, subject_id, questions: [{ n: 1, text: "Q", options: [{ label: "A", text: "A" }], answer: "A", solution: null }],
});

function school(classes: PackSchool["classes"]): PackSchool {
  return { id: "sch", name: "Math GPL Academy", schoolName: "Math GPL", description: null, classes };
}

const emptyTopics: PackSchool["classes"][number]["subjects"][number]["topics"] = [];

describe("normalizeSubjectKey", () => {
  it("ignores case and surrounding or inner whitespace", () => {
    expect(normalizeSubjectKey("  Mathematics ")).toBe("mathematics");
    expect(normalizeSubjectKey("MATHEMATICS")).toBe("mathematics");
    expect(normalizeSubjectKey("Math   ematics")).toBe("math ematics");
  });
});

describe("rollupPastQuestionSubjects", () => {
  const fixture = school([
    {
      id: "y1", name: "Year 1", subjects: [
        { id: "m1", name: "Mathematics", topics: emptyTopics, papers: [paper("waec-1", "WAEC 2023"), paper("jamb-1", "JAMB 2022")] },
        { id: "p1", name: "Physics", topics: emptyTopics, papers: [paper("phys-1", "Physics 2023", "phys")] },
      ],
    },
    {
      id: "y2", name: "Year 2", subjects: [
        { id: "m2", name: "  mathematics", topics: emptyTopics, papers: [paper("neco-2", "NECO 2024"), paper("waec-1", "WAEC 2023")] },
        { id: "c2", name: "Chemistry", topics: emptyTopics, papers: [paper("chem-2", "Chemistry 2024", "chem")] },
      ],
    },
    {
      id: "y3", name: "Year 3", subjects: [
        { id: "m3", name: "MATHEMATICS", topics: emptyTopics, papers: [paper("jamb-3", "JAMB 2024")] },
      ],
    },
  ]);

  it("lists each subject once and never includes class or year names", () => {
    const rolled = rollupPastQuestionSubjects(fixture);
    expect(rolled.map((s) => s.name)).toEqual(["Mathematics", "Physics", "Chemistry"]);
    expect(rolled.map((s) => s.key)).toEqual(["mathematics", "physics", "chemistry"]);
    const blob = JSON.stringify(rolled);
    expect(blob).not.toMatch(/Year [123]/i);
    expect(blob).not.toMatch(/y[123]/);
  });

  it("rolls papers from every year under one Mathematics and drops duplicate ids", () => {
    const math = rollupPastQuestionSubjects(fixture).find((s) => s.key === "mathematics")!;
    expect(math.papers.map((p) => p.id)).toEqual(["waec-1", "jamb-1", "neco-2", "jamb-3"]);
    expect(math.papers).toHaveLength(4);
  });

  it("keeps the first spelling of a subject name", () => {
    expect(rollupPastQuestionSubjects(fixture)[0].name).toBe("Mathematics");
  });

  it("returns an empty list when there is no school", () => {
    expect(rollupPastQuestionSubjects(null)).toEqual([]);
    expect(rollupPastQuestionSubjects(undefined)).toEqual([]);
  });
});
