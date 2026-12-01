import { JSDOM } from "jsdom";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "https://mathgpl.com", pretendToBeVisual: true });
for (const name of ["window", "document", "navigator", "HTMLElement", "HTMLInputElement", "HTMLButtonElement", "Element", "Node", "Event", "MouseEvent"]) {
  const value = (dom.window as unknown as Record<string, unknown>)[name];
  if (value) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}
Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true, writable: true });
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { AddQuestionGameControl } = await import("../AddQuestionGameControl");
afterAll(() => dom.window.close());

let host: HTMLDivElement; let root: ReturnType<typeof createRoot>;
beforeEach(() => { host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
const base = { currentGameId: null, games: [], gamesStatus: "ready" as const, onReloadGames: () => undefined, onSave: async () => undefined };
const render = async (p: Record<string, unknown>) => act(async () => { root.render(<AddQuestionGameControl eligible canEdit {...base} {...p} />); });
const menu = () => document.querySelector("[data-testid='question-game-menu']") as HTMLButtonElement | null;

describe("Add game → Add to MCQ", () => {
  it("adds an Add to MCQ item under the question menu", async () => {
    const onAddToMcq = vi.fn();
    await render({ variant: "menu", onAddToMcq });
    await act(async () => menu()!.click());
    const items = [...document.querySelectorAll("[role='menuitem']")].map((e) => e.textContent);
    expect(items).toEqual(["Add Game", "Add to MCQ"]);
    await act(async () => (document.querySelector("[data-testid='add-to-mcq']") as HTMLButtonElement).click());
    expect(onAddToMcq).toHaveBeenCalledTimes(1);
  });
  it("works on Adventure / MCQ activities (not game-eligible) for an editor", async () => {
    await render({ variant: "menu", eligible: false, onAddToMcq: () => undefined });
    await act(async () => menu()!.click());
    expect([...document.querySelectorAll("[role='menuitem']")].map((e) => e.textContent)).toEqual(["Add to MCQ"]);
  });
  it("is hidden from students and other teachers (no onAddToMcq given)", async () => {
    await render({ variant: "menu", canEdit: false });
    expect(menu()).toBeNull();
  });
  it("keeps the old behaviour when not offered", async () => {
    await render({ variant: "menu", eligible: false });
    expect(menu()).toBeNull();
  });
});
