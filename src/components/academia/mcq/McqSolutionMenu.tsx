/**
 * NB-9: one MCQ question's Solution menu.
 * - Floating: the lesson-note solution (path a), drawn inline as before.
 * - Practice / Play: the Academia activity linked with "Add to MCQ" (path b).
 *   Practice opens that activity's Smartboard, Play its Game; both can open
 *   full screen and their Back returns to this question.
 * - A linked activity that was deleted (or is not visible) shows a message.
 * With only a Floating solution the button toggles it directly, as before.
 */
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Gamepad2, Loader2, Maximize2, PenLine, Sigma } from "lucide-react";
import { toast } from "sonner";
import McqSolutionBoard from "@/components/academia/mcq/McqSolutionBoard";
import type { AcademiaActivity } from "@/lib/academia/api";
import type { McqQuestion } from "@/lib/academia/mcq/core";
import {
  linksByQuestion,
  listMcqLinks,
  loadLinkedActivities,
  solutionChoices,
  solutionHref,
  showSolutionButton,
  type McqActivityLink,
  type McqLinkSide,
} from "@/lib/academia/mcq/links";
import { withReturn } from "@/lib/academia/mcq/returnState";

const FULLSCREEN_PREF = "mcq-solution-fullscreen";

/** Links + linked activities for one paper (none offline / without a paper). */
export function useMcqLinks(paperId: string | null | undefined) {
  const q = useQuery({
    queryKey: ["mcq-links", paperId],
    enabled: !!paperId,
    queryFn: async () => {
      const links = linksByQuestion(await listMcqLinks(paperId!));
      const activities = await loadLinkedActivities([...links.values()].map((l) => l.activity_id));
      return { links, activities };
    },
  });
  // Only trust data of the expected shape (no paper / offline → no links).
  const data = paperId && q.data && q.data.links instanceof Map && q.data.activities instanceof Map ? q.data : undefined;
  return {
    loading: !!paperId && !!q.isLoading,
    linkFor: (n: number): McqActivityLink | null => data?.links.get(n) ?? null,
    /** undefined while loading; null when the linked activity is gone. */
    activityFor: (link: McqActivityLink | null): AcademiaActivity | null | undefined =>
      !link ? null : !data ? undefined : data.activities.get(link.activity_id) ?? null,
  };
}

export default function McqSolutionMenu({ question, link, activity, returnPath, onLeave, navigate }: {
  question: Pick<McqQuestion, "n" | "solution">;
  link: McqActivityLink | null;
  activity: AcademiaActivity | null | undefined;
  /** This MCQ page's address; Practice / Play Back returns here. */
  returnPath: string;
  /** Park the student's place before leaving. */
  onLeave?: () => void;
  navigate: (href: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [floating, setFloating] = useState(false);
  const [busy, setBusy] = useState<McqLinkSide | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => {
    try { setFullscreen(localStorage.getItem(FULLSCREEN_PREF) === "1"); } catch { /* ignore */ }
  }, []);
  useEffect(() => { setOpen(false); setFloating(false); }, [question.n]);

  if (!showSolutionButton({ solution: question.solution, link })) return null;
  const choices = solutionChoices({ solution: question.solution, link, activity });
  const onlyFloating = !link;

  const toggleFullscreen = (on: boolean) => {
    setFullscreen(on);
    try { localStorage.setItem(FULLSCREEN_PREF, on ? "1" : "0"); } catch { /* ignore */ }
  };

  const openSide = async (side: McqLinkSide) => {
    if (!activity || busy) return;
    // Full screen must be asked inside the tap, before any await.
    if (fullscreen && typeof document !== "undefined" && !document.fullscreenElement) {
      void document.documentElement.requestFullscreen?.().catch(() => undefined);
    }
    setBusy(side);
    try {
      const api = await import("@/lib/academia/api");
      const entry = activity.kind === "mcq" ? null : await api.enterActivity(activity.id);
      const href = solutionHref(activity, side, entry);
      if (!href) throw new Error("This activity is not ready yet. Ask your teacher to finish it.");
      void api.startAttempt(activity.session_id, side, activity.id).catch(() => undefined);
      onLeave?.();
      navigate(withReturn(href, returnPath));
    } catch (e) {
      toast.error((e as Error).message || "This activity could not be opened.");
      setBusy(null);
    }
  };

  const solutionToggle = (
    <button type="button" data-testid="mcq-solution" aria-expanded={onlyFloating ? floating : open}
      onClick={() => (onlyFloating ? setFloating((s) => !s) : setOpen((s) => !s))}
      className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs font-semibold hover:border-primary">
      <PenLine className="h-3.5 w-3.5" /> {(onlyFloating ? floating : open) ? "Hide solution" : "Solution"}
    </button>
  );

  return (
    <div className="mt-4" data-testid="mcq-solution-menu">
      {solutionToggle}
      {!onlyFloating && open && (
        <div role="menu" aria-label="Solution" className="mt-3 space-y-3 rounded-2xl border border-border bg-muted/30 p-3">
          {activity === undefined && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading the solution…</p>
          )}
          <div className="flex flex-wrap gap-2">
            {choices.map((c) => c.kind === "floating" ? (
              <button key="floating" type="button" role="menuitem" data-testid="solution-floating" aria-pressed={floating}
                onClick={() => setFloating((s) => !s)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-semibold ${floating ? "border-primary bg-primary/10 text-primary" : "border-border bg-card hover:border-primary/60"}`}>
                <Sigma className="h-4 w-4" /> Floating solution
              </button>
            ) : c.kind === "practice" || c.kind === "play" ? (
              <button key={c.kind} type="button" role="menuitem" data-testid={`solution-${c.kind}`} disabled={!!busy}
                onClick={() => void openSide(c.kind as McqLinkSide)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-2 text-sm font-semibold hover:border-primary/60 disabled:opacity-60">
                {busy === c.kind ? <Loader2 className="h-4 w-4 animate-spin" /> : c.kind === "practice" ? <PenLine className="h-4 w-4" /> : <Gamepad2 className="h-4 w-4" />}
                {c.kind === "practice" ? "Practice" : "Play"}
              </button>
            ) : (
              <p key="missing" role="alert" data-testid="solution-missing" className="w-full rounded-xl border border-dashed border-border bg-background px-3 py-2 text-sm text-muted-foreground">{c.message}</p>
            ))}
          </div>
          {choices.some((c) => c.kind === "practice" || c.kind === "play") && (
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
              <input type="checkbox" checked={fullscreen} onChange={(e) => toggleFullscreen(e.target.checked)} data-testid="solution-fullscreen" />
              <Maximize2 className="h-3.5 w-3.5" /> Open full screen · Back returns to this question
            </label>
          )}
        </div>
      )}
      {floating && question.solution && <div className="mt-3"><McqSolutionBoard solution={question.solution} keyId={`${question.n}`} /></div>}
    </div>
  );
}
