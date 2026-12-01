import { JSDOM } from "jsdom";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "https://mathgpl.com/academia/mcq/act-mcq", pretendToBeVisual: true });
for (const name of ["window", "document", "navigator", "HTMLElement", "HTMLInputElement", "HTMLButtonElement", "Element", "Node", "Event", "MouseEvent", "localStorage"]) {
  const value = (dom.window as unknown as Record<string, unknown>)[name];
  if (value) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}
Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true, writable: true });

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/components/academia/mcq/McqSolutionBoard", () => ({ default: () => <div data-testid="floating-board">board</div> }));
const enterActivity = vi.fn(async () => ({ ready: true, class_id: "cls-1", assessment_id: "asm-1", game_id: "game-1" }));
const startAttempt = vi.fn(async () => undefined);
vi.mock("@/lib/academia/api", () => ({ enterActivity, startAttempt }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { default: McqSolutionMenu } = await import("../McqSolutionMenu");
afterAll(() => dom.window.close());

let host: HTMLDivElement; let root: ReturnType<typeof createRoot>;
beforeEach(() => { host = document.createElement("div"); document.body.append(host); root = createRoot(host); enterActivity.mockClear(); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

const solution = { lines: [{ equation: "y=10" }] };
const activity = { id: "act-q", session_id: "s1", kind: "question", ref_id: "", title: "Q", difficulty: null, position: 0, tier: "beginner", assessment_id: "asm-1", game_id: "game-1" } as never;
const link = { id: "l1", paper_id: "p1", question_n: 1, activity_id: "act-q", sides: ["practice", "play"] } as never;
const q = (sel: string) => document.querySelector(sel) as HTMLButtonElement | null;
const click = async (el: Element | null) => { if (!el) throw new Error("missing"); await act(async () => { (el as HTMLButtonElement).click(); }); };

async function show(props: Record<string, unknown>) {
  const navigate = vi.fn(); const onLeave = vi.fn();
  await act(async () => { root.render(<McqSolutionMenu question={{ n: 1, solution: null }} link={null} activity={null} returnPath="/academia/mcq/act-mcq" navigate={navigate} onLeave={onLeave} {...props} />); });
  return { navigate, onLeave };
}

describe("MCQ Solution menu", () => {
  it("a single question with only a Floating solution shows Solution and toggles the board", async () => {
    await show({ question: { n: 1, solution } });
    expect(q("[data-testid='mcq-solution']")).not.toBeNull();
    await click(q("[data-testid='mcq-solution']"));
    expect(q("[data-testid='floating-board']")).not.toBeNull();
  });
  it("is hidden without solution or link", async () => {
    await show({});
    expect(q("[data-testid='mcq-solution']")).toBeNull();
  });
  it("offers Floating, Practice and Play for a linked question", async () => {
    await show({ question: { n: 1, solution }, link, activity });
    await click(q("[data-testid='mcq-solution']"));
    expect(q("[data-testid='solution-floating']")).not.toBeNull();
    expect(q("[data-testid='solution-practice']")).not.toBeNull();
    expect(q("[data-testid='solution-play']")).not.toBeNull();
    expect(q("[data-testid='solution-fullscreen']")).not.toBeNull();
  });
  it("Practice routes to the activity's Smartboard with Back to this question", async () => {
    const { navigate, onLeave } = await show({ link, activity });
    await click(q("[data-testid='mcq-solution']"));
    await click(q("[data-testid='solution-practice']"));
    expect(enterActivity).toHaveBeenCalledWith("act-q");
    expect(onLeave).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith("/academia/practice/cls-1/asm-1?academia=act-q&return=%2Facademia%2Fmcq%2Fact-mcq");
  });
  it("Play routes to the activity's Game with Back to this question", async () => {
    const { navigate } = await show({ link, activity });
    await click(q("[data-testid='mcq-solution']"));
    await click(q("[data-testid='solution-play']"));
    expect(navigate).toHaveBeenCalledWith("/game/play/game-1?classId=cls-1&academia=act-q&return=%2Facademia%2Fmcq%2Fact-mcq");
  });
  it("a deleted activity shows a clear message", async () => {
    await show({ link, activity: null });
    await click(q("[data-testid='mcq-solution']"));
    expect(q("[data-testid='solution-missing']")?.textContent).toMatch(/removed/);
    expect(q("[data-testid='solution-practice']")).toBeNull();
  });
});
