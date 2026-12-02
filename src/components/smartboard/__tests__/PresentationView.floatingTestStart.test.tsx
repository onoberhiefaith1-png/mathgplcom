import { act } from "react";
import { expect, it } from "vitest";
import { boardKey, buildBoardScope } from "@/lib/smartboard/boardScope";
import type { SmartboardLessonSource } from "@/lib/smartboard/presentation";
import { boardDom } from "./boardMountSupport";

it("opens a fresh Floating Numbers test at the first step despite a cached later line", async () => {
  const dom = boardDom({ width: 1440, height: 844 });
  try {
    const source: SmartboardLessonSource = {
      title: "Selling price",
      beats: [{ id: "q", kind: "problem", content: "Find the cost price.",
        sectionId: "section", sectionKind: "exercise", sectionLabel: "Exercise" }],
      reservoirs: [{
        beatId: "q", caption: "Exercise",
        fragments: ["= ₦34,500", "= 15% of cost price", "= ₦30,000"],
        lines: ["= ₦34,500", "= 15% of cost price", "= ₦30,000"].map((equation, index) => ({
          equation, fillers: [equation], containers: [], lineId: "l" + index,
          fragmentStart: index, fragmentEnd: index + 1, marks: 2,
        })),
      }],
    };
    const scope = buildBoardScope({
      studentId: "student", classId: "class", workspace: "floating_test", assessmentId: "test", questionId: "q",
    });
    const stored = boardKey("floatLineIdx", scope) + ":0";
    localStorage.setItem(stored, "2");
    const PresentationView = (await import("../PresentationView")).default;
    await dom.render(<PresentationView role="student" source={source} workspace="floating_test" testMode
      assessmentId="test" classId="class" boardStudentId="student" boardQuestionId="q" />);
    const openTray = document.querySelector<HTMLButtonElement>('button[aria-label="Toggle floating numbers"]');
    expect(openTray).not.toBeNull();
    await act(async () => openTray?.click());
    expect(document.querySelector('[title="L1 of 3"]')?.textContent).toBe("L1");
    const next = document.querySelector<HTMLButtonElement>('button[aria-label="Next line"]');
    expect(next).not.toBeNull();
    await act(async () => next?.click());
    // Line 1 is still incomplete; navigation must be free. Later solution
    // text must not copy onto the board as a note.
    expect(document.querySelector('[title="L2 of 3"]')?.textContent).toBe("L2");
    expect(document.querySelector("main")?.textContent).not.toContain("30,000");
    expect(localStorage.getItem(stored)).toBe("2");
  } finally {
    await dom.cleanup();
  }
}, 90000);
