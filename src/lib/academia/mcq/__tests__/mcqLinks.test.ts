import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

// In-memory academia_mcq_links / academia_activities for the data-access tests.
type Row = Record<string, unknown>;
const tables: Record<string, Row[]> = { academia_mcq_links: [], academia_activities: [] };
let failTable: string | null = null;
function query(table: string) {
  const filters: [string, unknown][] = [];
  let inFilter: [string, unknown[]] | null = null;
  let pendingUpsert: Row | null = null;
  const rows = () => (tables[table] ?? []).filter((r) => filters.every(([k, v]) => r[k] === v) && (!inFilter || inFilter[1].includes(r[inFilter[0]])));
  const result = () => failTable === table
    ? { data: null, error: { message: `relation "public.${table}" does not exist` } }
    : { data: rows(), error: null };
  const api: Record<string, unknown> = {
    select: () => api,
    eq: (k: string, v: unknown) => { filters.push([k, v]); return api; },
    in: (k: string, v: unknown[]) => { inFilter = [k, v]; return api; },
    upsert: (row: Row) => {
      pendingUpsert = row;
      if (failTable !== table) {
        const list = tables[table]!;
        const i = list.findIndex((r) => r.paper_id === row.paper_id && r.question_n === row.question_n);
        const saved = { id: i >= 0 ? list[i]!.id : `link-${list.length + 1}`, created_at: new Date().toISOString(), ...row };
        if (i >= 0) list[i] = saved; else list.push(saved);
        filters.push(["paper_id", row.paper_id], ["question_n", row.question_n]);
      }
      return api;
    },
    delete: () => { const del = { eq: (k: string, v: unknown) => { filters.push([k, v]); return del; }, then: (res: (v: unknown) => void) => { tables[table] = (tables[table] ?? []).filter((r) => !filters.every(([k, v]) => r[k] === v)); res({ error: null }); } }; return del; },
    single: async () => { const r = result(); return { data: r.data?.[0] ?? null, error: r.error ?? (pendingUpsert ? null : null) }; },
    maybeSingle: async () => { const r = result(); return { data: r.data?.[0] ?? null, error: r.error }; },
    then: (res: (v: unknown) => void) => res(result()),
  };
  return api;
}
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (t: string) => query(t), rpc: async () => ({ data: "org-1", error: null }) } }));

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

describe("academia_mcq_links create / read", () => {
  beforeEach(() => { tables.academia_mcq_links = []; tables.academia_activities = [{ id: "act-q", kind: "question" }]; failTable = null; });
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
  it("names the migration when the table is not there yet, and reads as no links", async () => {
    failTable = "academia_mcq_links";
    await expect(links.linkActivityToMcq("paper-1", 1, "act-q")).rejects.toThrow(/20261201090000/);
    expect(await links.listMcqLinks("paper-1")).toEqual([]);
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
