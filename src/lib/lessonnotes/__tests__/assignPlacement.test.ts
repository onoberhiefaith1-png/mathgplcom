import { Schema } from "@tiptap/pm/model";
import { describe, expect, it } from "vitest";
import { assignmentLayout, documentAssignEndpoints, solutionHeadingHasAssign } from "../assignmentEndpoints";

// Original design: a multiple-choice question's Assign is under its options,
// after "Correct answer is …"; every other Solution has Assign at its TOP, in
// the heading row right after Floating — never under the working. Derived at
// render time, so Co-Pilot notes with no Assign marker get it too.
const schema = new Schema({ nodes: {
  doc: { content: "block+" },
  text: { group: "inline" },
  paragraph: { group: "block", content: "inline*" },
  heading: { group: "block", content: "inline*", attrs: {
    level: { default: 2 }, sectionId: { default: null }, ownerQuestionId: { default: null },
  } },
  hardBreak: { group: "inline", inline: true },
} });
const heading = (text: string, level = 2, extra: object = {}) => ({
  type: "heading", attrs: { level, ...extra }, content: [{ type: "text", text }],
});
const p = (...rows: string[]) => ({ type: "paragraph", content: rows.flatMap((text, i) =>
  [...(i ? [{ type: "hardBreak" }] : []), { type: "text", text }]) });
const headingPositions = (doc: ReturnType<typeof schema.nodeFromJSON>, text: string) => {
  const out: number[] = [];
  doc.descendants((node, pos) => { if (node.type.name === "heading" && node.textContent === text) out.push(pos); });
  return out;
};

describe("Assign placement", () => {
  it("a floating-number (worked) solution: Assign in the Solution heading row, nothing drawn under the working", () => {
    const doc = schema.nodeFromJSON({ type: "doc", content: [
      heading("Example 1"), p("Solve 2x + 3 = 11"), heading("Solution", 4), p("2x = 8"), p("x = 4"),
    ] });
    const layout = assignmentLayout(doc);
    const [solution] = headingPositions(doc, "Solution");
    expect(solutionHeadingHasAssign(layout, solution!)).toBe(true);
    expect(layout.endpoints.map((e) => e.kind)).toEqual(["worked"]);
    expect(documentAssignEndpoints(layout.endpoints)).toEqual([]);
  });

  it("a multiple-choice question: Assign after the correct answer only, none beside Floating", () => {
    const doc = schema.nodeFromJSON({ type: "doc", content: [
      heading("Example 1"), p("Which number is even?", "A. 1", "B. 2", "C. 3", "Correct answer is B"),
      heading("Solution", 4), p("2 is divisible by 2."),
    ] });
    const layout = assignmentLayout(doc);
    const [solution] = headingPositions(doc, "Solution");
    expect(solutionHeadingHasAssign(layout, solution!)).toBe(false);
    const drawn = documentAssignEndpoints(layout.endpoints);
    expect(drawn.map((e) => e.kind)).toEqual(["mcq"]);
    expect(doc.resolve(drawn[0]!.at).nodeBefore?.textContent).toContain("Correct answer is B");
  });

  it("Co-Pilot style notes (no owner ids, no markers, solution not yet filled) still get Assign beside Floating", () => {
    const doc = schema.nodeFromJSON({ type: "doc", content: [
      heading("Lesson: Linear equations", 1),
      heading("Exercise 1", 3), p("Solve x - 7 = 2"), heading("Solution", 4),
      heading("Exercise 2", 3), p("Solve 3x = 12"), heading("Solution", 4), p("x = 4"),
    ] });
    const layout = assignmentLayout(doc);
    const solutions = headingPositions(doc, "Solution");
    expect(solutions).toHaveLength(2);
    for (const pos of solutions) expect(solutionHeadingHasAssign(layout, pos)).toBe(true);
    expect(documentAssignEndpoints(layout.endpoints)).toEqual([]);
  });

  it("mixed note: each question keeps its own placement", () => {
    const doc = schema.nodeFromJSON({ type: "doc", content: [
      heading("Question 1"), p("Which is prime?", "A. 4", "B. 6", "C. 7", "Correct answer: C"), heading("Solution", 4), p("7 has two factors."),
      heading("Question 2"), p("Solve x + 1 = 5"), heading("Solution", 4), p("x = 4"),
    ] });
    const layout = assignmentLayout(doc);
    const [mcqSolution, workedSolution] = headingPositions(doc, "Solution");
    expect(solutionHeadingHasAssign(layout, mcqSolution!)).toBe(false);
    expect(solutionHeadingHasAssign(layout, workedSolution!)).toBe(true);
    expect(documentAssignEndpoints(layout.endpoints).map((e) => e.kind)).toEqual(["mcq"]);
  });
});
