import { JSDOM } from "jsdom";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "https://mathgpl.com/academia/mcq/act-mcq", pretendToBeVisual: true });
for (const name of ["window", "document", "navigator", "HTMLElement", "HTMLInputElement", "HTMLButtonElement", "HTMLIFrameElement", "Element", "Node", "Event", "MouseEvent", "localStorage"]) {
  const value = (dom.window as unknown as Record<string, unknown>)[name];
  if (value) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}
Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true, writable: true });

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/components/academia/mcq/McqSolutionBoard", () => ({ default: () => <div data-testid="floating-board">board</div> }));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { default: McqSolutionMenu } = await import("../McqSolutionMenu");
const { MCQ_EMBED_FRAME } = await import("@/lib/academia/mcq/embed");
afterAll(() => dom.window.close());

let host: HTMLDivElement; let root: ReturnType<typeof createRoot>;
beforeEach(() => { host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

const solution = { lines: [{ equation: "y=10" }] };
const activity = { id: "act-q", session_id: "s1", kind: "question", ref_id: "", title: "If y = 5√x", difficulty: null, position: 0, tier: "beginner", assessment_id: "asm-1", game_id: "game-1" } as never;
const link = { id: "l1", paper_id: "p1", question_n: 1, activity_id: "act-q", sides: ["practice", "play"] } as never;
const q = (sel: string) => document.querySelector(sel) as HTMLElement | null;
const click = async (el: Element | null) => { if (!el) throw new Error("missing"); await act(async () => { (el as HTMLButtonElement).click(); }); };
const show = (props: Record<string, unknown>) => act(async () => { root.render(<McqSolutionMenu question={{ n: 1, solution: null }} link={null} activity={null} {...props} />); });

describe("MCQ Solution — lesson-note solution", () => {
  it("a single question with a Floating solution opens the Smartboard inline", async () => {
    await show({ question: { n: 1, solution } });
    await click(q("[data-testid='mcq-solution']"));
    expect(q("[data-testid='floating-board']")).not.toBeNull();
    expect(q("[data-testid='mcq-activity-region']")).toBeNull();
    expect(document.body.textContent).not.toMatch(/Floating solution|Play\b/);
  });
  it("is hidden without solution or link", async () => {
    await show({});
    expect(q("[data-testid='mcq-solution']")).toBeNull();
  });
});

describe("MCQ Solution — linked activity opens the real Academia pages", () => {
  it("Solution opens the activity's Academia card in the Smartboard region", async () => {
    await show({ link, activity });
    await click(q("[data-testid='mcq-solution']"));
    const frame = q("[data-testid='mcq-activity-frame']") as HTMLIFrameElement;
    expect(frame.getAttribute("src")).toBe("/academia/activity/act-q");
    expect(frame.getAttribute("name")).toBe(MCQ_EMBED_FRAME);
    expect(q("[data-testid='mcq-activity-region']")?.dataset.full).toBe("0");
    // No lookalike rows: Practice / Play come from the real card inside the frame.
    expect(q("[data-testid='solution-practice']")).toBeNull();
  });
  it("an MCQ-kind activity opens its own MCQ page", async () => {
    await show({ link, activity: { ...(activity as object), kind: "mcq" } });
    await click(q("[data-testid='mcq-solution']"));
    expect(q("[data-testid='mcq-activity-frame']")?.getAttribute("src")).toBe("/academia/mcq/act-q");
  });
  it("full screen toggles the region; Back to the question closes it", async () => {
    await show({ link, activity });
    await click(q("[data-testid='mcq-solution']"));
    await click(q("[data-testid='mcq-activity-fullscreen']"));
    expect(q("[data-testid='mcq-activity-region']")?.dataset.full).toBe("1");
    await click(q("[data-testid='mcq-activity-fullscreen']"));
    expect(q("[data-testid='mcq-activity-region']")?.dataset.full).toBe("0");
    await click(q("[data-testid='mcq-activity-back']"));
    expect(q("[data-testid='mcq-activity-region']")).toBeNull();
  });
  it("with both, Solution keeps the Floating board and Practice & Play opens the card", async () => {
    await show({ question: { n: 1, solution }, link, activity });
    await click(q("[data-testid='mcq-solution']"));
    expect(q("[data-testid='floating-board']")).not.toBeNull();
    await click(q("[data-testid='mcq-practice-play']"));
    expect(q("[data-testid='mcq-activity-frame']")).not.toBeNull();
    expect(q("[data-testid='floating-board']")).toBeNull();
  });
  it("a deleted activity shows a clear message", async () => {
    await show({ link, activity: null });
    await click(q("[data-testid='mcq-solution']"));
    expect(q("[data-testid='solution-missing']")?.textContent).toMatch(/removed/);
    expect(q("[data-testid='mcq-activity-frame']")).toBeNull();
  });
});

describe("MCQ Solution — the page folds its numbers while the activity is open", () => {
  it("reports open and closed, and full screen reaches the frame", async () => {
    const seen: boolean[] = [];
    await show({ link, activity, onActivityOpenChange: (open: boolean) => seen.push(open) });
    await click(q("[data-testid='mcq-solution']"));
    expect(seen.at(-1)).toBe(true);
    expect((window as unknown as { __mcqEmbedFull?: boolean }).__mcqEmbedFull).toBe(false);
    await click(q("[data-testid='mcq-activity-fullscreen']"));
    expect((window as unknown as { __mcqEmbedFull?: boolean }).__mcqEmbedFull).toBe(true);
    await click(q("[data-testid='mcq-activity-back']"));
    expect(seen.at(-1)).toBe(false);
    expect((window as unknown as { __mcqEmbedFull?: boolean }).__mcqEmbedFull).toBe(false);
  });
});
