import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { boardDom } from "./boardMountSupport";
import { useNotebook } from "@/hooks/useNotebook";
import { useSmartboardSync } from "@/hooks/useSmartboardSync";

// The classroom Smartboard: every Next opens the next lesson section, and the
// question sections bring up their floating numbers — with students in the class.
const loose = (sec: string, text: string) => ({ id: `${sec}-t`, section_id: sec, subsection_id: null, kind: "text", content_ascii: text, order_index: 0 });
const textSection = (n: number, kind: string, text: string) => ({
  id: `sec-${n}`, notebook_id: "nb-1", kind, title: null, order_index: n, subsections: [], loose: [loose(`sec-${n}`, text)],
});
const example = (n: number, a: number, b: number) => ({
  id: `sec-${n}`, notebook_id: "nb-1", kind: "example", title: null, order_index: n, loose: [],
  subsections: [{
    id: `sec-${n}-sub`, section_id: `sec-${n}`, order_index: 0,
    blocks: [
      { id: `sec-${n}-p`, section_id: `sec-${n}`, subsection_id: `sec-${n}-sub`, kind: "problem", content_ascii: `Work out ${a} + ${b}`, order_index: 0 },
      { id: `sec-${n}-s`, section_id: `sec-${n}`, subsection_id: `sec-${n}-sub`, kind: "solution", content_ascii: `${a}+${b}\n= ${a + b}`, order_index: 1 },
    ],
    floating_lines: [{ lineId: `l-${n}`, equation: `${a}+${b}`, fillers: [String(a), "+", String(b)], containers: [] }],
    floating_bucket: null, floating_highlights: null,
  }],
});

let dom: ReturnType<typeof boardDom>;
const pause = async () => act(async () => { await new Promise((r) => setTimeout(r, 60)); });
const counter = () => [...document.querySelectorAll("span")].map((s) => s.textContent ?? "").find((t) => /^\d+ \/ \d+$/.test(t.trim()))?.trim();
const nextButton = () => [...document.querySelectorAll<HTMLButtonElement>('button[aria-label="Next section"]')].find((b) => !b.disabled);
const notebookRow = { id: "nb-1", owner_id: "teacher", title: "Metric", teacher: "", class_name: "", session: "", subject: "", subtopic: "", color_index: 0, document_json: null, paper_style: "", paper_size: "", zoom: 1 };

describe("right-edge Next is never covered", () => {
  it("the two-point line tool sits fully below the right-edge Next chevron", async () => {
    const { rightEdgeSpans, RIGHT_TOOL_TOP } = await import("@/lib/smartboard/classControlLayout");
    const { next, twoPointTool } = rightEdgeSpans();
    expect(twoPointTool[0]).toBeGreaterThan(next[1]);
    expect(RIGHT_TOOL_TOP).toBe(`calc(50% + ${twoPointTool[0]}px)`);
  });
});

describe("classroom Smartboard Next steps through the lesson sections", () => {
  afterEach(async () => {
    const nb = useNotebook("nb-1") as any;
    nb.structureError = undefined; nb.structureLoaded = undefined;
    await dom.cleanup(); vi.restoreAllMocks();
  });

  it("each Next opens the next section, then the floating-number questions, with students present", async () => {
    dom = boardDom({ width: 1440, height: 900 });
    const nb = useNotebook("nb-1") as any;
    nb.notebook = notebookRow;
    nb.sections = [textSection(0, "introduction", "Metric units measure length."), textSection(1, "explanation", "1 km = 1000 m"), example(2, 3, 4), example(3, 5, 6)];
    nb.structureLoaded = true;
    const sync = useSmartboardSync({ classId: null, role: "teacher" }) as any;
    sync.selfId = "teacher";
    sync.activeStudentId = "student-a";
    sync.incoming = { v: 1, author: "student-a", ts: Date.now(), beatCursor: 0, sourceNotebookId: "nb-1" };
    const PresentationView = (await import("../PresentationView")).default;
    await dom.render(<PresentationView role="teacher" classId="class-1" notebookId="nb-1" />);
    await pause();
    expect(counter()).toBe("1 / 5");
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) {
      const next = nextButton();
      expect(next, `Next enabled at step ${i + 1}`).toBeTruthy();
      await act(async () => next!.click());
      await pause();
      seen.push(counter()!);
    }
    expect(seen).toEqual(["2 / 5", "3 / 5", "4 / 5", "5 / 5"]);
    // On the question sections the two-point tool no longer sits on the
    // right-edge Next.
    const rail = document.querySelector<HTMLElement>('[data-testid="smartboard-two-point-rail"]');
    if (rail) expect(rail.style.transform).toBe("");
    // Previous walks back through the same sections.
    const prev = [...document.querySelectorAll<HTMLButtonElement>('button[aria-label="Previous section"]')].find((b) => !b.disabled)!;
    await act(async () => prev.click());
    await pause();
    expect(counter()).toBe("4 / 5");
    await act(async () => nextButton()!.click());
    await pause();
    expect(nextButton()).toBeFalsy();
    expect(document.querySelector('[data-testid="smartboard-sections-status"]')).toBeNull();
  }, 30_000);

  it("a student board survives a frame naming an unknown surface or pen (it crashed and remounted)", async () => {
    dom = boardDom({ width: 1440, height: 900 });
    const nb = useNotebook("nb-1") as any;
    nb.notebook = notebookRow;
    nb.sections = [textSection(0, "introduction", "Metric units measure length."), example(1, 3, 4)];
    nb.structureLoaded = true;
    const sync = useSmartboardSync({ classId: null, role: "student" }) as any;
    sync.selfId = "student-a";
    sync.activeStudentId = null;
    sync.incoming = { v: 1, author: "teacher", ts: Date.now(), beatCursor: 1, sourceNotebookId: "nb-1", surface: "paper", profileId: "not-a-pen" };
    const PresentationView = (await import("../PresentationView")).default;
    await dom.render(<PresentationView role="student" classId="class-1" notebookId="nb-1" />);
    await pause();
    expect(counter(), "board applied the frame and kept rendering").toBe("2 / 3");
    sync.incoming = null;
  }, 30_000);

  it("shows a load error with Try again instead of a silent one-page lesson", async () => {
    dom = boardDom({ width: 1440, height: 900 });
    const nb = useNotebook("nb-1") as any;
    nb.notebook = notebookRow;
    nb.sections = [];
    nb.structureLoaded = false;
    nb.structureError = "canceling statement due to statement timeout";
    nb.reloadStructure = vi.fn();
    const PresentationView = (await import("../PresentationView")).default;
    await dom.render(<PresentationView role="teacher" classId="class-1" notebookId="nb-1" />);
    await pause();
    const status = document.querySelector<HTMLElement>('[data-testid="smartboard-sections-status"]');
    expect(status?.dataset.status).toBe("error");
    expect(status?.textContent).toMatch(/Could not load this lesson's sections/);
    await act(async () => document.querySelector<HTMLButtonElement>('[data-testid="smartboard-sections-retry"]')!.click());
    expect(nb.reloadStructure).toHaveBeenCalledTimes(1);
  }, 30_000);
});
