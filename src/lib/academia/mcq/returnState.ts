/**
 * NB-9: leaving an MCQ question for its linked Practice / Play keeps the
 * student's place. The question index and picked answers are parked in
 * sessionStorage under the MCQ page address and restored once on return.
 */
import type { McqAnswers } from "./core";

export interface McqReturnState { idx: number; answers: McqAnswers; at: number }
const PREFIX = "mcq-return:";
const MAX_AGE_MS = 6 * 60 * 60 * 1000;

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const store = (): StorageLike | null => {
  try { return typeof window !== "undefined" ? window.sessionStorage : null; } catch { return null; }
};

export function saveMcqReturn(key: string, state: { idx: number; answers: McqAnswers }, s: StorageLike | null = store(), now = Date.now()) {
  try { s?.setItem(PREFIX + key, JSON.stringify({ idx: state.idx, answers: state.answers, at: now })); } catch { /* full / private mode */ }
}

/** Read and clear: a return restores once; a later fresh visit starts clean. */
export function takeMcqReturn(key: string, s: StorageLike | null = store(), now = Date.now()): McqReturnState | null {
  if (!s) return null;
  let raw: string | null = null;
  try { raw = s.getItem(PREFIX + key); s.removeItem(PREFIX + key); } catch { return null; }
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as McqReturnState;
    if (!Number.isInteger(v.idx) || v.idx < 0 || typeof v.answers !== "object" || !v.answers) return null;
    if (typeof v.at !== "number" || now - v.at > MAX_AGE_MS) return null;
    return v;
  } catch { return null; }
}

/** True when a Practice / Play `return` address is an MCQ question page. */
export function isMcqReturn(path: string | null | undefined): boolean {
  return !!path && /^\/(academia\/mcq|mcq)\/[^/?#]+/.test(path);
}

/** Only same-site paths are followed. */
export function safeReturnPath(path: string | null | undefined): string | null {
  return path && path.startsWith("/") && !path.startsWith("//") ? path : null;
}

/** Add `return` to a Practice / Play address so its Back reaches the question. */
export function withReturn(href: string, returnPath: string): string {
  const [base, query = ""] = href.split("?");
  const params = new URLSearchParams(query);
  params.set("return", returnPath);
  return `${base}?${params.toString()}`;
}
