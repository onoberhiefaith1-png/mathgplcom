// @vitest-environment node
import { act, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { JSDOM } from "jsdom";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { ACADEMIA_APP_NAV, academiaAppHeaderTitle, isPastQuestionsViewKind } from "@/pages/academiaApp/academiaAppNav";
import { ChangeClassSubject, LearnPastQuestionClasses, LearnPastQuestionPapers, LearnPastQuestionSubjects } from "@/pages/academiaApp/LearnPastQuestions";
import type { PackClass } from "@/lib/offline/academiaStore";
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
  id, title, subject_id: "m1", questions: [{ n: 1, text: "Q", options: [{ label: "A", text: "A" }], answer: "A", solution: null }],
});

const year1: PackClass = {
  id: "y1", name: "Year 1", subjects: [
    { id: "m1", name: "Mathematics", topics: [], papers: [paper("waec-y1", "WAEC 2023"), paper("jamb-y1", "JAMB 2022")] },
    { id: "p1", name: "Physics", topics: [], papers: [paper("phys-y1", "Physics 2023")] },
  ],
};
const year2: PackClass = {
  id: "y2", name: "Year 2", subjects: [
    { id: "m2", name: "Mathematics", topics: [], papers: [paper("neco-y2", "NECO 2024")] },
  ],
};

describe("Academia bottom navigation", () => {
  it("has exactly the five existing tabs and no Past Questions tab", () => {
    expect(ACADEMIA_APP_NAV.map((t) => t.label)).toEqual(["Home", "Learn", "History", "Evaluation", "My account"]);
    expect(ACADEMIA_APP_NAV).toHaveLength(5);
    expect(ACADEMIA_APP_NAV.some((t) => /past questions/i.test(t.label))).toBe(false);
  });
});

describe("Academia header title swap", () => {
  it("says Academia on ordinary views and Past Questions for every step of the flow", () => {
    expect(academiaAppHeaderTitle("home")).toBe("Academia");
    expect(academiaAppHeaderTitle("school")).toBe("Academia");
    expect(academiaAppHeaderTitle("past-questions")).toBe("Past Questions");
    expect(academiaAppHeaderTitle("past-questions-subjects")).toBe("Past Questions");
    expect(academiaAppHeaderTitle("past-questions-papers")).toBe("Past Questions");
    expect(academiaAppHeaderTitle("paper", true)).toBe("Past Questions");
    expect(academiaAppHeaderTitle("paper")).toBe("Academia");
  });

  it("treats the class, subject and papers steps as the Past Questions flow", () => {
    expect(isPastQuestionsViewKind("past-questions")).toBe(true);
    expect(isPastQuestionsViewKind("past-questions-subjects")).toBe(true);
    expect(isPastQuestionsViewKind("past-questions-papers")).toBe(true);
    expect(isPastQuestionsViewKind("school")).toBe(false);
  });
});

describe("Past Questions class → subject → papers flow", () => {
  it("lists each class and opens the one the student taps", async () => {
    const opened: string[] = [];
    await render(<LearnPastQuestionClasses classes={[year1, year2]} onOpen={(c) => opened.push(c.id)} />);
    expect(host.textContent).toContain("Year 1");
    expect(host.textContent).toContain("Year 2");
    expect(host.textContent).toContain("Choose a class");
    await act(async () => (host.querySelector("[data-testid=past-questions-class-y1]") as HTMLButtonElement).click());
    expect(opened).toEqual(["y1"]);
  });

  it("lists only the subjects of the chosen class, with Change class/subject", async () => {
    const opened: string[] = [];
    let change = 0;
    await render(<LearnPastQuestionSubjects classTitle="Year 1" subjects={year1.subjects} onOpen={(s) => opened.push(s.id)} onChange={() => { change += 1; }} />);
    expect(host.textContent).toContain("Year 1");
    expect(host.textContent).toContain("Mathematics");
    expect(host.textContent).toContain("Physics");
    expect(host.textContent).not.toContain("NECO 2024");
    expect(host.textContent).toContain("Change class/subject");
    await act(async () => (host.querySelector("[data-testid=past-questions-subject-m1]") as HTMLButtonElement).click());
    expect(opened).toEqual(["m1"]);
    await act(async () => (host.querySelector("[data-testid=change-class-subject]") as HTMLButtonElement).click());
    expect(change).toBe(1);
  });

  it("lists that class and subject's papers and marks the paper being resumed", async () => {
    const opened: string[] = [];
    const papers = year1.subjects[0].papers as OfflinePaper[];
    await render(<LearnPastQuestionPapers classTitle="Year 1" subjectName="Mathematics" papers={papers} resumePaperId="jamb-y1" onOpen={(p) => opened.push(p.id)} onChange={() => undefined} />);
    expect(host.textContent).toContain("Year 1");
    expect(host.textContent).toContain("Mathematics");
    expect(host.textContent).toContain("WAEC 2023");
    expect(host.textContent).toContain("JAMB 2022");
    expect(host.textContent).toContain("Continue");
    await act(async () => (host.querySelector("[data-testid=past-questions-paper-jamb-y1]") as HTMLButtonElement).click());
    expect(opened).toEqual(["jamb-y1"]);
  });
});

describe("Change class/subject", () => {
  it("invokes the callback", async () => {
    let n = 0;
    await render(<ChangeClassSubject onClick={() => { n += 1; }} />);
    await act(async () => (host.querySelector("[data-testid=change-class-subject]") as HTMLButtonElement).click());
    expect(n).toBe(1);
  });
});
