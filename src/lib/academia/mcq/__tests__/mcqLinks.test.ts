import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

// In-memory tables for the data-access tests.
type Row = Record<string, unknown>;
const tables: Record<string, Row[]> = { academia_mcq_links: [], academia_activities: [], academia_mcq_papers: [] };
let failTable: string | null = null;
let me = "t1";
function query(table: string) {
  const filters: [string, unknown][] = [];
  let inFilter: [string, unknown[]] | null = null;
  let op: "select" | "upsert" | "update" | "delete" = "select";
  let payload: Row | null = null;
  const matching = () => (tables[table] ?? []).filter((r) => filters.every(([k, v]) => r[k] === v) && (!inFilter || inFilter[1].includes(r[inFilter[0]])));
  const run = () => {
    if (failTable === table) return { data: null, error: { code: "PGRST205", message: `Could not find the table 'public.${table}' in the schema cache` } };
    if (op === "upsert") {
      const list = tables[table]!;
      const i = list.findIndex((r) => r.paper_id === payload!.paper_id && r.question_n === payload!.question_n);
      const saved = { id: `link-${list.length + 1}`, created_at: new Date().toISOString(), created_by: me, ...(i >= 0 ? list[i] : {}), ...payload };
      if (i >= 0) list[i] = saved; else list.push(saved);
      return { data: [saved], error: null };
    }
    const rows = matching();
    if (op === "update") { rows.forEach((r) => Object.assign(r, payload)); return { data: rows, error: null }; }
    if (op === "delete") { tables[table] = (tables[table] ?? []).filter((r) => !rows.includes(r)); return { data: rows, error: null }; }
    return { data: rows, error: null };
  };
  const api: Record<string, unknown> = {
    select: () => api,
    eq: (k: string, v: unknown) => { filters.push([k, v]); return api; },
    in: (k: string, v: unknown[]) => { inFilter = [k, v]; return api; },
    upsert: (row: Row) => { op = "upsert"; payload = row; return api; },
    update: (row: Row) => { op = "update"; payload = row; return api; },
    delete: () => { op = "delete"; return api; },
    single: async () => { const r = run(); return { data: r.data?.[0] ?? null, error: r.error }; },
    maybeSingle: async () => { const r = run(); return { data: r.data?.[0] ?? null, error: r.error }; },
    then: (res: (v: unknown) => void) => res(run()),
  };
  return api;
}
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  from: (t: string) => query(t),
  rpc: async () => ({ data: "org-1", error: null }),
  auth: { getUser: async () => ({ data: { user: { id: me } } }) },
} }));

const links = await import("../links");
const { solutionChoices, solutionHref, showSolutionButton, normalizeSides, linksByQuestion, activitySides, MISSING_ACTIVITY_MESSAGE } = links;

const solution = { lines: [{ equation: "y = 5\\sqrt{4} = 10" }] };
const question = { id: "act-q", kind: "question" as const, assessment_id: "asm-1", game_id: "game-1" };

describe("Solution button visibility (single-question fix)", () => {
  it("shows for a single question that has a Floating solution", () => {
    expect(showSolutionButton({ solution, link: null })).toBe(true);
  });
  it("shows for a question that only has an activity link", () => {
    expect(showSolutionButton({ solution: null, link: { activity_id: "a" } })).toBe(true);
  });
  it("hides when there is neither", () => {
    expect(showSolutionButton({ solution: null, link: null })).toBe(false);
    expect(showSolutionButton({ solution: undefined, link: undefined })).toBe(false);
  });
  it("SessionMcqPage no longer requires more than one question", () => {
    const src = readFileSync("src/pages/academia/mcq/SessionMcqPage.tsx", "utf8");
    expect(src).not.toMatch(/qs\.length\s*>\s*1\s*&&\s*q\.solution/);
    expect(src).toContain("<McqSolutionMenu");
  });
});

describe("Solution menu choices", () => {
  it("offers Floating, Practice and Play for a linked question with a solution", () => {
    const c = solutionChoices({ solution, link: { activity_id: "act-q", sides: ["practice", "play"] }, activity: question });
    expect(c.map((x) => x.kind)).toEqual(["floating", "practice", "play"]);
  });
  it("only offers the sides the link asks for and the activity can open", () => {
    expect(solutionChoices({ link: { activity_id: "act-q", sides: ["play"] }, activity: question }).map((x) => x.kind)).toEqual(["play"]);
    expect(solutionChoices({ link: { activity_id: "act-q", sides: ["practice", "play"] }, activity: { ...question, game_id: null } }).map((x) => x.kind)).toEqual(["practice"]);
  });
  it("an Adventure plays; an MCQ activity practises", () => {
    expect(activitySides({ kind: "adventure", assessment_id: null, game_id: null })).toEqual(["play"]);
    expect(activitySides({ kind: "mcq", assessment_id: null, game_id: null })).toEqual(["practice"]);
  });
  it("a deleted activity shows a clear message and keeps the Floating solution", () => {
    const c = solutionChoices({ solution, link: { activity_id: "gone", sides: ["practice"] }, activity: null });
    expect(c[0]).toEqual({ kind: "floating" });
    expect(c[1]).toEqual({ kind: "missing", message: MISSING_ACTIVITY_MESSAGE });
  });
  it("waits (no message) while the activity is loading", () => {
    expect(solutionChoices({ link: { activity_id: "x", sides: ["play"] }, activity: undefined })).toEqual([]);
  });
  it("normalises sides", () => {
    expect(normalizeSides(["play", "play", "bogus"])).toEqual(["play"]);
    expect(normalizeSides([])).toEqual(["practice", "play"]);
  });
});

describe("Solution menu routing", () => {
  const entry = { ready: true, class_id: "cls-1", assessment_id: "asm-1", game_id: "game-1" };
  it("Practice opens the activity's Smartboard", () => {
    expect(solutionHref(question, "practice", entry)).toBe("/academia/practice/cls-1/asm-1?academia=act-q");
  });
  it("Play opens the activity's Game", () => {
    expect(solutionHref(question, "play", entry)).toBe("/game/play/game-1?classId=cls-1&academia=act-q");
  });
  it("Adventure Play and MCQ Practice use their own pages", () => {
    expect(solutionHref({ id: "adv", kind: "adventure" }, "play", entry)).toBe("/academia/adventure/adv");
    expect(solutionHref({ id: "m", kind: "mcq" }, "practice", null)).toBe("/academia/mcq/m");
    expect(solutionHref({ id: "m", kind: "mcq" }, "play", null)).toBeNull();
  });
  it("returns null when the activity is not ready", () => {
    expect(solutionHref(question, "practice", { ready: false })).toBeNull();
    expect(solutionHref(question, "play", { ...entry, game_id: null })).toBeNull();
  });
});

describe("Add to MCQ create / read", () => {
  const paper = () => ({ id: "paper-1", subject_id: "sub", created_by: "t1", questions: [{ n: 1, text: "Q1", options: [], answer: "A" }, { n: 3, text: "Q3", options: [], answer: "B" }] });
  beforeEach(() => {
    me = "t1"; failTable = null;
    tables.academia_mcq_links = [];
    tables.academia_mcq_papers = [paper()];
    tables.academia_activities = [{ id: "act-q", kind: "question", created_by: "t1" }, { id: "act-other", kind: "question", created_by: "t1" }, { id: "act-t2", kind: "question", created_by: "t2" }];
  });
  it("creates a link and reads it back by question", async () => {
    const saved = await links.linkActivityToMcq("paper-1", 3, "act-q", ["practice"]);
    expect(saved).toMatchObject({ paper_id: "paper-1", question_n: 3, activity_id: "act-q", sides: ["practice"] });
    const rows = await links.listMcqLinks("paper-1");
    expect(rows).toHaveLength(1);
    expect(linksByQuestion(rows).get(3)?.activity_id).toBe("act-q");
  });
  it("re-linking the same question replaces its activity", async () => {
    await links.linkActivityToMcq("paper-1", 3, "act-q");
    await links.linkActivityToMcq("paper-1", 3, "act-other");
    const rows = await links.listMcqLinks("paper-1");
    expect(rows).toHaveLength(1);
    expect(rows[0]!.activity_id).toBe("act-other");
  });
  it("rejects a missing question number", async () => {
    await expect(links.linkActivityToMcq("paper-1", 0, "act-q")).rejects.toThrow(/Choose a paper/);
  });
  it("without the new table, keeps the link on the paper's question (real save, not a fake)", async () => {
    failTable = "academia_mcq_links";
    const saved = await links.linkActivityToMcq("paper-1", 3, "act-q", ["practice", "play"]);
    expect(saved.activity_id).toBe("act-q");
    const kept = (tables.academia_mcq_papers[0]!.questions as { n: number; activityLink?: { activity_id: string; created_by: string } }[]).find((q) => q.n === 3);
    expect(kept?.activityLink).toMatchObject({ activity_id: "act-q", created_by: "t1" });
    const rows = await links.listMcqLinks("paper-1");
    expect(rows.map((r) => [r.question_n, r.activity_id])).toEqual([[3, "act-q"]]);
  });
  it("fails loudly when the paper write is refused", async () => {
    failTable = "academia_mcq_links";
    tables.academia_mcq_papers = []; // RLS hides / skips the paper
    await expect(links.linkActivityToMcq("paper-1", 3, "act-q")).rejects.toThrow(/no longer available/);
  });
  it("a teacher cannot link another teacher's activity or into another teacher's set", async () => {
    await expect(links.linkActivityToMcq("paper-1", 3, "act-t2")).rejects.toThrow(/activities you created/);
    me = "t2";
    tables.academia_activities.push({ id: "act-t2b", kind: "question", created_by: "t2" });
    await expect(links.linkActivityToMcq("paper-1", 3, "act-t2b")).rejects.toThrow(/MCQ sets you created/);
  });
  it("the school admin can link any activity into any set, and change another's link", async () => {
    await links.linkActivityToMcq("paper-1", 3, "act-q");
    me = "admin";
    const saved = await links.linkActivityToMcq("paper-1", 3, "act-t2", ["play"], { userId: "admin", isSchoolAdmin: true });
    expect(saved.activity_id).toBe("act-t2");
  });
  it("only the link's creator or an admin may replace or remove it", async () => {
    tables.academia_mcq_links.push({ id: "x", paper_id: "paper-1", question_n: 1, activity_id: "act-t2", sides: ["play"], created_by: "t2" });
    await expect(links.linkActivityToMcq("paper-1", 1, "act-q")).rejects.toThrow(/Only they or a school admin/);
    await expect(links.unlinkMcqQuestion("paper-1", 1)).rejects.toThrow(/school admin, can remove/);
    await links.unlinkMcqQuestion("paper-1", 1, { userId: "admin", isSchoolAdmin: true });
    expect(tables.academia_mcq_links).toHaveLength(0);
  });
  it("table links win over paper-kept ones", () => {
    const merged = links.mergeLinks(
      [{ id: "t", paper_id: "p", question_n: 1, activity_id: "a-table", sides: ["play"] }],
      links.paperQuestionLinks("p", [{ n: 1, text: "", options: [], answer: null, activityLink: { activity_id: "a-json", sides: ["practice"], created_by: "t1", created_at: "" } },
        { n: 2, text: "", options: [], answer: null, activityLink: { activity_id: "a-2", sides: ["practice"], created_by: "t1", created_at: "" } }]),
    );
    expect(merged.map((m) => m.activity_id)).toEqual(["a-table", "a-2"]);
  });
  it("loads only activities that still exist", async () => {
    const map = await links.loadLinkedActivities(["act-q", "deleted"]);
    expect([...map.keys()]).toEqual(["act-q"]);
  });
  it("Path (a) lesson-note solution linking is untouched", () => {
    const src = readFileSync("src/components/lessonnotes/McqAssignPicker.tsx", "utf8");
    expect(src).toContain("await linkSolution(paper.id, n, notebookId, subsectionId)");
  });
});

describe("migration", () => {
  const sql = readFileSync("supabase/migrations/20261201090000_academia_mcq_links_and_practice_youtube.sql", "utf8");
  it("creates the link table with RLS and the practice YouTube column", () => {
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS public\.academia_mcq_links/);
    expect(sql).toMatch(/ENABLE ROW LEVEL SECURITY/);
    expect(sql).toMatch(/UNIQUE \(paper_id, question_n\)/);
    expect(sql).toMatch(/ON DELETE CASCADE/);
    expect(sql).toMatch(/practice_youtube_url/);
  });
});
