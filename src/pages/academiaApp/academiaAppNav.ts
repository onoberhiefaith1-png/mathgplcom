/**
 * The Academia app's primary navigation. Past Questions is not a tab — it lives
 * inside Learn (a header entry before the Beginner tier switcher).
 */
export const ACADEMIA_APP_NAV = [
  { k: "home", label: "Home" },
  { k: "learn", label: "Learn" },
  { k: "history", label: "History" },
  { k: "evaluation", label: "Evaluation" },
  { k: "account", label: "My account" },
] as const;

export type AcademiaAppTab = (typeof ACADEMIA_APP_NAV)[number]["k"];

const PAST_QUESTION_VIEWS = new Set([
  "past-questions",
  "past-questions-subjects",
  "past-questions-papers",
]);

/** Top header label: "Academia" until the Learn Past Questions flow is open. */
export function academiaAppHeaderTitle(viewKind: string, inPastQuestionsFlow = false): "Past Questions" | "Academia" {
  if (PAST_QUESTION_VIEWS.has(viewKind) || inPastQuestionsFlow) return "Past Questions";
  return "Academia";
}

export const isPastQuestionsViewKind = (viewKind: string) => PAST_QUESTION_VIEWS.has(viewKind);
