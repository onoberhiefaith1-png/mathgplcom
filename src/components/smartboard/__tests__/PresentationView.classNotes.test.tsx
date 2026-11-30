import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { boardDom } from "./boardMountSupport";
import { useNotebook } from "@/hooks/useNotebook";
import { useSmartboardSync } from "@/hooks/useSmartboardSync";

// Class notes opened from a class: the teacher's Next and floating numbers
// must keep working. A board from a student who no longer holds the pen (or a
// saved copy with no author) used to be applied to the teacher's board, which
// snapped the lesson back after every click.
const block = (sec: string, kind: string, text: string, i: number) => ({
  id: `${sec}-${kind}`, section_id: sec, subsection_id: `${sec}-sub`, kind, content_ascii: text, order_index: i,
});
const section = (n: number) => ({
  id: `sec-${n}`, notebook_id: "nb-1", kind: "example", title: null, order_index: n,
  subsections: [{
    id: `sec-${n}-sub`, section_id: `sec-${n}`, order_index: 0,
    blocks: [block(`sec-${n}`, "problem", `${n}+${n}`, 0), block(`sec-${n}`, "solution", `${n}+${n}\n= ${2 * n}`, 1)],
    floating_lines: null, floating_bucket: null, floating_highlights: null,
  }],
  loose: [],
});
let dom: ReturnType<typeof boardDom>;
const pause = async () => act(async () => { await new Promise((r) => setTimeout(r, 60)); });
const buttons = (label: string) => [...document.querySelectorAll<HTMLButtonElement>(`button[aria-label="${label}"]`)];
const canGoBack = () => buttons("Previous section").some((b) => !b.disabled);

describe("class controls never cover the teacher's navigation rail", () => {
  it("both class controls sit fully above the rail", async () => {
    const { classControlSpans } = await import("@/lib/smartboard/classControlLayout");
    const { rail, studentEdit, studentAccess } = classControlSpans();
    for (const span of [studentEdit, studentAccess]) expect(span[1]).toBeLessThan(rail[0]);
    expect(studentEdit[1]).toBeLessThanOrEqual(studentAccess[0]);
  });
});

describe("class notes on the class smartboard (teacher)", () => {
  afterEach(async () => { await dom.cleanup(); vi.restoreAllMocks(); });

  it("Next works, and a board from a student without the pen never moves the teacher back", async () => {
    dom = boardDom({ width: 1440, height: 900 });
    const nb = useNotebook("nb-1") as any;
    nb.notebook = { id: "nb-1", owner_id: "teacher", title: "Note", teacher: "", class_name: "", session: "", subject: "", subtopic: "", color_index: 0, document_json: null, paper_style: "", paper_size: "", zoom: 1 };
    nb.sections = [section(1), section(2), section(3)];
    const sync = useSmartboardSync({ classId: null, role: "teacher" }) as any;
    sync.selfId = "teacher";
    sync.activeStudentId = null;
    sync.incoming = null;
    const PresentationView = (await import("../PresentationView")).default;
    const view = () => <PresentationView role="teacher" classId="class-1" notebookId="nb-1" />;
    await dom.render(view());
    await pause();
    const next = buttons("Next section").find((b) => !b.disabled);
    expect(next, "Next is enabled in class mode").toBeTruthy();
    await act(async () => next!.click());
    await pause();
    expect(canGoBack()).toBe(true);

    // A student who held the pen earlier, and a saved copy with no author.
    for (const author of ["old-holder", ""]) {
      sync.incoming = { v: 1, author, ts: Date.now(), beatCursor: 0, sourceNotebookId: "nb-1" };
      await dom.render(view());
      await pause();
      expect(canGoBack(), `board from "${author}" ignored`).toBe(true);
    }

    // Students present and one holds the pen: their frames still never move
    // the teacher's section, and Next / Previous keep answering the teacher.
    sync.activeStudentId = "pen";
    for (let i = 0; i < 3; i++) {
      sync.incoming = { v: 1, author: "pen", ts: Date.now() + i, beatCursor: 0, activeLineIdx: 0, lineEngaged: false, sourceNotebookId: "nb-1" };
      await dom.render(view());
      await pause();
      expect(canGoBack(), "pen holder never moves the teacher's section").toBe(true);
    }
    const prev = buttons("Previous section").find((b) => !b.disabled)!;
    await act(async () => prev.click());
    await pause();
    expect(canGoBack()).toBe(false);
    const again = buttons("Next section").find((b) => !b.disabled)!;
    await act(async () => again.click());
    await pause();
    expect(canGoBack()).toBe(true);

    // The left rail (Undo/Redo/Previous/Next) is always tappable in a class.
    const rail = buttons("Next section").map((b) => b.parentElement as HTMLElement).find((el) => el.style.pointerEvents);
    expect(rail?.style.pointerEvents).toBe("auto");
    expect(rail?.style.opacity).toBe("1");
  }, 20_000);
});
