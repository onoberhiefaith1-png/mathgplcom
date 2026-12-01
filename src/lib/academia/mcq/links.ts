/**
 * NB-9 bridge: one MCQ paper question → one existing Academia activity.
 * The student's Solution menu on that question then offers the activity's
 * Practice (Smartboard) and/or Play (Game) beside the Floating solution.
 */
import { supabase } from "@/integrations/supabase/client";
import type { AcademiaActivity } from "@/lib/academia/api";
import type { McqSolution } from "./core";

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

/** Create or replace the activity linked to one paper question. */
export async function linkActivityToMcq(paperId: string, n: number, activityId: string, sides: readonly McqLinkSide[] = MCQ_LINK_SIDES): Promise<McqActivityLink> {
  if (!paperId || !activityId || !Number.isInteger(n) || n < 1) throw new Error("Choose a paper and a question first.");
  const { data, error } = await db
    .from("academia_mcq_links")
    .upsert({ paper_id: paperId, question_n: n, activity_id: activityId, sides: normalizeSides(sides) }, { onConflict: "paper_id,question_n" })
    .select("*")
    .single();
  if (error) {
    if (/academia_mcq_links/.test(error.message ?? "") && /(does not exist|schema cache)/i.test(error.message ?? "")) {
      throw new Error("Linking to MCQ needs the latest database update (migration 20261201090000). Ask the school admin to apply it.");
    }
    throw new Error(error.message || "The link could not be saved.");
  }
  return { ...(data as McqActivityLink), sides: normalizeSides((data as McqActivityLink).sides) };
}

export async function unlinkMcqQuestion(paperId: string, n: number) {
  const { error } = await db.from("academia_mcq_links").delete().eq("paper_id", paperId).eq("question_n", n);
  if (error) throw new Error(error.message);
}

/** Every link on one paper. A missing table (migration not applied) reads as none. */
export async function listMcqLinks(paperId: string): Promise<McqActivityLink[]> {
  if (!paperId) return [];
  const { data, error } = await db.from("academia_mcq_links").select("*").eq("paper_id", paperId);
  if (error) return [];
  return ((data ?? []) as McqActivityLink[]).map((row) => ({ ...row, sides: normalizeSides(row.sides) }));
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
