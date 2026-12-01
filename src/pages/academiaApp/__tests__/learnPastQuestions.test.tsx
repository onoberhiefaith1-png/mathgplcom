// @vitest-environment node
import { act, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { JSDOM } from "jsdom";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { ACADEMIA_APP_NAV, academiaAppHeaderTitle, isPastQuestionsViewKind } from "@/pages/academiaApp/academiaAppNav";
import { LearnPastQuestions, LearnPastQuestionPapers } from "@/pages/academiaApp/LearnPastQuestions";
import type { RolledPastQuestionSubject } from "@/lib/offline/pastQuestionSubjects";
import type { OfflinePaper } from "@/lib/offline/extendedActivities";

const ownedDom = typeof document === "undefined"
  ? new JSDOM("<!doctype html><html><body></body></html>", { url: "https://mathgpl.com/academia-app", pretendToBeVisual: true })
  : null;
if (ownedDom) {
  for (const name of ["window", "document", "navigator", "HTMLElement", "Element", "Node"]) {
    Object.defineProperty(globalThis, name, { value: (ownedDom.window as unknown as Record<string, unknown>)[name], configurable: true, writable: true });
  }
}
const { createRoot } = await import("react-dom/client");
afterAll(() => ownedDom?.window.close());

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
const render = async (node: ReactNode) => { await act(async () => root.render(node)); };

const paper = (id: string, title: string): OfflinePaper => ({
  id, title, subject_id: "math", questions: [{ n: 1, text: "Q", options: [{ label: "A", text: "A" }], answer: "A", solution: null }],
});

describe("Academia bottom navigation", () => {
  it("has exactly the five existing tabs and no Past Questions tab", () => {
    expect(ACADEMIA_APP_NAV.map((t) => t.label)).toEqual(["Home", "Learn", "History", "Evaluation", "My account"]);
    expect(ACADEMIA_APP_NAV).toHaveLength(5);
    expect(ACADEMIA_APP_NAV.some((t) => /past questions/i.test(t.label))).toBe(false);
  });
});

describe("Academia header title swap", () => {
  it("says Academia on ordinary views and Past Questions in the Learn flow", () => {
    expect(academiaAppHeaderTitle("home")).toBe("Academia");
    expect(academiaAppHeaderTitle("school")).toBe("Academia");
    expect(academiaAppHeaderTitle("learn")).toBe("Academia");
    expect(academiaAppHeaderTitle("past-questions")).toBe("Past Questions");
    expect(academiaAppHeaderTitle("past-questions-subject")).toBe("Past Questions");
    expect(academiaAppHeaderTitle("paper", true)).toBe("Past Questions");
    expect(academiaAppHeaderTitle("paper")).toBe("Academia");
  });

  it("treats only the Past Questions views as the flow that can toggle back", () => {
    expect(isPastQuestionsViewKind("past-questions")).toBe(true);
    expect(isPastQuestionsViewKind("past-questions-subject")).toBe(true);
    expect(isPastQuestionsViewKind("school")).toBe(false);
  });
});

describe("Learn Past Questions subject list", () => {
  const subjects: RolledPastQuestionSubject[] = [
    { key: "mathematics", name: "Mathematics", papers: [paper("a", "WAEC 2023"), paper("b", "JAMB 2024")] },
    { key: "physics", name: "Physics", papers: [paper("c", "Physics 2023")] },
  ];

  it("shows subject names only, never classes or years, and opens a subject", async () => {
    const opened: string[] = [];
    await render(<LearnPastQuestions subjects={subjects} onOpen={(s) => opened.push(s.key)} />);
    expect(host.textContent).toContain("Mathematics");
    expect(host.textContent).toContain("Physics");
    expect(host.textContent).toContain("2 papers");
    expect(host.textContent).not.toMatch(/Year/i);
    expect(host.textContent).not.toMatch(/Class/i);
    const math = host.querySelector("[data-testid=past-questions-subject-mathematics]") as HTMLButtonElement;
    await act(async () => math.click());
    expect(opened).toEqual(["mathematics"]);
  });
});

describe("Learn Past Questions papers", () => {
  it("lists every rolled-up paper under that subject", async () => {
    const opened: string[] = [];
    const papers = [paper("waec-1", "WAEC 2023"), paper("jamb-1", "JAMB 2024")];
    await render(<LearnPastQuestionPapers subjectName="Mathematics" papers={papers} onOpen={(p) => opened.push(p.id)} />);
    expect(host.textContent).toContain("Mathematics");
    expect(host.textContent).toContain("WAEC 2023");
    expect(host.textContent).toContain("JAMB 2024");
    const buttons = [...host.querySelectorAll("button")];
    await act(async () => (buttons[0] as HTMLButtonElement).click());
    expect(opened).toEqual(["waec-1"]);
  });
});
