/**
 * NB-9 bridge: one MCQ paper question → one existing Academia activity.
 * The student's Solution menu on that question then offers the activity's
 * Practice (Smartboard) and/or Play (Game) beside the Floating solution.
 */
import { supabase } from "@/integrations/supabase/client";
import type { AcademiaActivity } from "@/lib/academia/api";
import type { McqQuestion, McqQuestionActivityLink, McqSolution } from "./core";
import { canAddActivityToMcq, canEditMcqLink, linkDeniedReason, type LinkActor } from "./linkPermissions";

// academia_mcq_links arrives with migration 20261201090000; until the
// generated types catch up, address it through an untyped handle.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export type McqLinkSide = "practice" | "play";
export const MCQ_LINK_SIDES: McqLinkSide[] = ["practice", "play"];

export interface McqActivityLink {
  id: string;
  paper_id: string;
  question_n: number;
  activity_id: string;
  sides: McqLinkSide[];
  created_by?: string | null;
  created_at?: string;
}

/** Only the two known sides, de-duplicated, in a fixed order. Empty → both. */
export function normalizeSides(sides: readonly string[] | null | undefined): McqLinkSide[] {
  const set = new Set((sides ?? []).filter((s): s is McqLinkSide => s === "practice" || s === "play"));
  const out = MCQ_LINK_SIDES.filter((s) => set.has(s));
  return out.length ? out : [...MCQ_LINK_SIDES];
}

/** Which sides an activity can actually open, whatever the link asks for. */
export function activitySides(a: Pick<AcademiaActivity, "kind" | "assessment_id" | "game_id">): McqLinkSide[] {
  if (a.kind === "adventure") return ["play"];
  if (a.kind === "mcq") return ["practice"];
  const out: McqLinkSide[] = [];
  if (a.assessment_id) out.push("practice");
  if (a.game_id) out.push("play");
  return out;
}

export type SolutionChoice =
  | { kind: "floating" }
  | { kind: "practice"; activityId: string }
  | { kind: "play"; activityId: string }
  | { kind: "missing"; message: string };

export const MISSING_ACTIVITY_MESSAGE =
  "The activity linked to this question has been removed or is not available to you. Ask your teacher to link it again.";
export const NOT_READY_MESSAGE =
  "The activity linked to this question is not ready yet. Ask your teacher to finish it.";

/**
 * The entries of one question's Solution menu.
 * - floating: the lesson-note solution (path a) when one is linked;
 * - practice / play: the linked activity's sides that it can really open;
 * - missing: a link exists but its activity is gone / unreadable / unready.
 * `activity` undefined = still loading (no missing message yet); null = gone.
 */
export function solutionChoices(opts: {
  solution?: McqSolution | null;
  link?: Pick<McqActivityLink, "activity_id" | "sides"> | null;
  activity?: Pick<AcademiaActivity, "id" | "kind" | "assessment_id" | "game_id"> | null;
}): SolutionChoice[] {
  const out: SolutionChoice[] = [];
  if (opts.solution) out.push({ kind: "floating" });
  if (!opts.link) return out;
  if (opts.activity === undefined) return out;
  if (opts.activity === null) return [...out, { kind: "missing", message: MISSING_ACTIVITY_MESSAGE }];
  const can = activitySides(opts.activity);
  const sides = normalizeSides(opts.link.sides).filter((s) => can.includes(s));
  if (!sides.length) return [...out, { kind: "missing", message: NOT_READY_MESSAGE }];
  for (const s of sides) out.push({ kind: s, activityId: opts.activity.id });
  return out;
}

/** The Solution button shows whenever a solution OR an activity link exists — one question or many. */
export function showSolutionButton(opts: { solution?: McqSolution | null; link?: unknown | null }): boolean {
  return !!opts.solution || !!opts.link;
}

/**
 * Where a Solution choice opens, given what enterActivity returned.
 * `back` is the MCQ question address, so Back returns to the same question.
 */
export function solutionHref(
  activity: Pick<AcademiaActivity, "id" | "kind">,
  side: McqLinkSide,
  entry: { ready: boolean; class_id?: string | null; assessment_id?: string | null; game_id?: string | null } | null,
): string | null {
  if (activity.kind === "mcq") return side === "practice" ? `/academia/mcq/${activity.id}` : null;
  if (!entry?.ready || !entry.class_id) return null;
  if (activity.kind === "adventure") return side === "play" ? `/academia/adventure/${activity.id}` : null;
  if (side === "practice") {
    if (!entry.assessment_id) return null;
    return `/academia/practice/${entry.class_id}/${entry.assessment_id}?${new URLSearchParams({ academia: activity.id })}`;
  }
  if (!entry.game_id) return null;
  return `/game/play/${entry.game_id}?${new URLSearchParams({ classId: entry.class_id, academia: activity.id })}`;
}

/** Map question number → its link, newest first wins if duplicates slip in. */
export function linksByQuestion(rows: McqActivityLink[]): Map<number, McqActivityLink> {
  const map = new Map<number, McqActivityLink>();
  const sorted = [...rows].sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? ""));
  for (const row of sorted) if (!map.has(row.question_n)) map.set(row.question_n, { ...row, sides: normalizeSides(row.sides) });
  return map;
}

// ── data access ──────────────────────────────────────────────────────────
// Links live in academia_mcq_links once migration 20261201090000 is applied.
// Until then (or if that table is unavailable) they are kept on the paper's
// own question (questions[n].activityLink), the same place the lesson-note
// solution is kept, so linking still works. Both are read and merged.

const isMissingTable = (error: { message?: string; code?: string } | null | undefined) =>
  !!error && (error.code === "42P01" || error.code === "PGRST205" ||
    (/academia_mcq_links/.test(error.message ?? "") && /(does not exist|schema cache|not find)/i.test(error.message ?? "")));

async function currentUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getUser();
  return data?.user?.id ?? null;
}

type PaperRow = { id: string; subject_id: string; created_by?: string | null; questions: McqQuestion[] };
async function loadPaperRow(paperId: string): Promise<PaperRow | null> {
  const { data, error } = await db.from("academia_mcq_papers").select("id, subject_id, created_by, questions").eq("id", paperId).maybeSingle();
  if (error) throw new Error(error.message || "The MCQ set could not be loaded.");
  return (data as PaperRow | null) ?? null;
}

/** Links kept on the paper's questions (fallback store). */
export function paperQuestionLinks(paperId: string, questions: McqQuestion[] | null | undefined): McqActivityLink[] {
  return (questions ?? [])
    .filter((q) => q.activityLink?.activity_id)
    .map((q) => ({
      id: `paper:${paperId}:${q.n}`,
      paper_id: paperId,
      question_n: q.n,
      activity_id: q.activityLink!.activity_id,
      sides: normalizeSides(q.activityLink!.sides),
      created_by: q.activityLink!.created_by ?? null,
      created_at: q.activityLink!.created_at,
    }));
}

/** Table rows win; paper-kept links fill the questions the table lacks. */
export function mergeLinks(tableRows: McqActivityLink[], paperRows: McqActivityLink[]): McqActivityLink[] {
  const seen = new Set(tableRows.map((r) => r.question_n));
  return [...tableRows, ...paperRows.filter((r) => !seen.has(r.question_n))];
}

/** Write questions[n].activityLink; null clears it. Verifies the write landed. */
export function withActivityLink(questions: McqQuestion[], n: number, link: McqQuestionActivityLink | null): McqQuestion[] {
  if (!questions.some((q) => q.n === n)) throw new Error(`Question ${n} is not in this MCQ set.`);
  return questions.map((q) => (q.n === n ? { ...q, activityLink: link } : q));
}

async function savePaperLink(paper: PaperRow, n: number, link: McqQuestionActivityLink | null) {
  const questions = withActivityLink(paper.questions ?? [], n, link);
  const { data, error } = await db.from("academia_mcq_papers")
    .update({ questions, updated_at: new Date().toISOString() }).eq("id", paper.id).select("id");
  if (error) throw new Error(error.message || "The link could not be saved.");
  // Row security can silently skip the update: never report a save that did not happen.
  if (!Array.isArray(data) || data.length === 0) throw new Error("You can only add to MCQ sets you created.");
}

/** Create or replace the activity linked to one paper question. */
export async function linkActivityToMcq(
  paperId: string,
  n: number,
  activityId: string,
  sides: readonly McqLinkSide[] = MCQ_LINK_SIDES,
  actor?: LinkActor,
): Promise<McqActivityLink> {
  if (!paperId || !activityId || !Number.isInteger(n) || n < 1) throw new Error("Choose a paper and a question first.");
  const userId = actor?.userId ?? (await currentUserId());
  const who: LinkActor = { userId, isSchoolAdmin: !!actor?.isSchoolAdmin };
  const [paper, activityRes] = await Promise.all([
    loadPaperRow(paperId),
    db.from("academia_activities").select("id, created_by").eq("id", activityId).maybeSingle(),
  ]);
  if (!paper) throw new Error("This MCQ set is no longer available.");
  const activity = activityRes?.data as { id: string; created_by?: string | null } | null;
  if (!activity) throw new Error("This activity is no longer available.");
  const existing = (await listMcqLinks(paperId, paper.questions)).find((l) => l.question_n === n) ?? null;
  const denied = linkDeniedReason(who, activity, paper, existing);
  if (denied) throw new Error(denied);
  const clean = normalizeSides(sides);

  const { data, error } = await db
    .from("academia_mcq_links")
    .upsert({ paper_id: paperId, question_n: n, activity_id: activityId, sides: clean }, { onConflict: "paper_id,question_n" })
    .select("*")
    .single();
  if (!error && data) return { ...(data as McqActivityLink), sides: normalizeSides((data as McqActivityLink).sides) };
  if (error && !isMissingTable(error)) {
    if (/row-level security|permission denied/i.test(error.message ?? "")) throw new Error("You can only add activities you created to MCQ sets you created.");
    throw new Error(error.message || "The link could not be saved.");
  }
  // Table not there yet: keep the link on the paper's question.
  const link: McqQuestionActivityLink = { activity_id: activityId, sides: clean, created_by: userId, created_at: new Date().toISOString() };
  await savePaperLink(paper, n, link);
  return { id: `paper:${paperId}:${n}`, paper_id: paperId, question_n: n, ...link };
}

export async function unlinkMcqQuestion(paperId: string, n: number, actor?: LinkActor) {
  const userId = actor?.userId ?? (await currentUserId());
  const who: LinkActor = { userId, isSchoolAdmin: !!actor?.isSchoolAdmin };
  const paper = await loadPaperRow(paperId);
  if (!paper) return;
  const existing = (await listMcqLinks(paperId, paper.questions)).find((l) => l.question_n === n) ?? null;
  if (!canEditMcqLink(who, existing)) throw new Error("Only the teacher who linked this question, or a school admin, can remove it.");
  const { error } = await db.from("academia_mcq_links").delete().eq("paper_id", paperId).eq("question_n", n);
  if (error && !isMissingTable(error)) throw new Error(error.message);
  if (paper.questions?.some((q) => q.n === n && q.activityLink)) await savePaperLink(paper, n, null);
}

/** Every link on one paper (table + paper-kept). */
export async function listMcqLinks(paperId: string, knownQuestions?: McqQuestion[]): Promise<McqActivityLink[]> {
  if (!paperId) return [];
  const { data, error } = await db.from("academia_mcq_links").select("*").eq("paper_id", paperId);
  const tableRows = error ? [] : ((data ?? []) as McqActivityLink[]).map((row) => ({ ...row, sides: normalizeSides(row.sides) }));
  let questions = knownQuestions;
  if (!questions) {
    try { questions = (await loadPaperRow(paperId))?.questions ?? []; } catch { questions = []; }
  }
  return mergeLinks(tableRows, paperQuestionLinks(paperId, questions));
}

/** The linked activities that still exist and that this user can read. */
export async function loadLinkedActivities(ids: string[]): Promise<Map<string, AcademiaActivity>> {
  const unique = [...new Set(ids.filter(Boolean))];
  const map = new Map<string, AcademiaActivity>();
  if (!unique.length) return map;
  const { data, error } = await db.from("academia_activities").select("*").in("id", unique);
  if (error) return map;
  for (const row of (data ?? []) as AcademiaActivity[]) map.set(row.id, row);
  return map;
}

/** The school org of an activity (for the MCQ picker's class/subject lists). */
export async function orgOfActivity(activityId: string): Promise<string | null> {
  const { data: row } = await db.from("academia_activities").select("session_id").eq("id", activityId).maybeSingle();
  if (!row?.session_id) return null;
  const { data } = await db.rpc("academia_org_of_session", { _session: row.session_id });
  return (data as string | null) ?? null;
}

/** Who is linking, for the UI rules (RLS repeats them on the server). */
export async function loadLinkActor(orgId: string | null): Promise<LinkActor> {
  const userId = await currentUserId();
  if (!userId || !orgId) return { userId, isSchoolAdmin: false };
  const [owner, manager] = await Promise.all([
    db.rpc("is_org_owner", { _org_id: orgId }),
    db.rpc("staff_is_manager", { _org: orgId }),
  ]);
  return { userId, isSchoolAdmin: owner?.data === true || manager?.data === true };
}

/** Add to MCQ access for one activity: its creator or a school admin. */
export async function loadMcqLinkAccess(activityId: string): Promise<{ actor: LinkActor; canAdd: boolean; orgId: string | null }> {
  const [{ data: row }, orgId] = await Promise.all([
    db.from("academia_activities").select("id, created_by").eq("id", activityId).maybeSingle(),
    orgOfActivity(activityId),
  ]);
  const actor = await loadLinkActor(orgId);
  return { actor, orgId, canAdd: !!row && canAddActivityToMcq(actor, row as { created_by?: string | null }) };
}
