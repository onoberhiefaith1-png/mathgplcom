/**
 * NB-9: one MCQ question's Solution.
 * - From a lesson note (Floating solution): "Solution" opens the Floating
 *   Numbers Smartboard inline, exactly as before.
 * - With an Academia activity linked ("Add to MCQ"): the REAL Academia pages
 *   open in that same region — first the activity's card with its Practice /
 *   Play, then the real Practice Smartboard (with its YouTube split) or the
 *   real Game. A full-screen toggle enlarges the region; "Back to the
 *   question" closes it. The MCQ page itself never navigates away, so the
 *   chosen answer stays.
 * - A linked activity that was removed shows a clear message.
 */
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Loader2, Maximize2, Minimize2, PenLine } from "lucide-react";
import McqSolutionBoard from "@/components/academia/mcq/McqSolutionBoard";
import type { AcademiaActivity } from "@/lib/academia/api";
import type { McqQuestion } from "@/lib/academia/mcq/core";
import {
  linksByQuestion,
  listMcqLinks,
  loadLinkedActivities,
  solutionChoices,
  showSolutionButton,
  type McqActivityLink,
} from "@/lib/academia/mcq/links";
import { embeddedActivityHref, MCQ_EMBED_FRAME, setMcqEmbedFull } from "@/lib/academia/mcq/embed";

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

type Panel = null | "floating" | "activity";

/** The real Academia activity pages, in the Smartboard's region. */
export function McqActivityRegion({ activity, onClose }: { activity: Pick<AcademiaActivity, "id" | "kind" | "title">; onClose: () => void }) {
  const box = useRef<HTMLDivElement | null>(null);
  const [full, setFull] = useState(false);
  const [native, setNative] = useState(false);
  useEffect(() => {
    const sync = () => {
      const on = !!document.fullscreenElement && document.fullscreenElement === box.current;
      setNative(on);
      if (!on) setFull((f) => (native ? false : f));
    };
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, [native]);
  useEffect(() => () => { if (document.fullscreenElement && document.fullscreenElement === box.current) void document.exitFullscreen?.(); }, []);
  // Video and the split are full-screen only; the pages in the frame follow this.
  useEffect(() => { setMcqEmbedFull(full || native); }, [full, native]);
  useEffect(() => () => setMcqEmbedFull(false), []);

  const toggleFull = async () => {
    const el = box.current;
    if (!el) return;
    if (full || native) {
      if (document.fullscreenElement) await document.exitFullscreen?.().catch(() => undefined);
      setFull(false);
      return;
    }
    setFull(true);
    // Real full screen where the browser allows it; otherwise the region fills the window.
    await el.requestFullscreen?.().catch(() => undefined);
  };
  const close = async () => {
    if (document.fullscreenElement) await document.exitFullscreen?.().catch(() => undefined);
    setFull(false);
    onClose();
  };

  return (
    <div
      ref={box}
      data-testid="mcq-activity-region"
      data-full={full || native ? "1" : "0"}
      className={full || native
        ? "fixed inset-0 z-[120] flex flex-col bg-background"
        : "relative mt-3 flex h-[min(78vh,760px)] min-h-[420px] flex-col overflow-hidden rounded-2xl border border-border bg-card"}
    >
      <div className="flex items-center gap-2 border-b border-border bg-background/95 px-2 py-1.5 text-sm">
        <button type="button" onClick={() => void close()} data-testid="mcq-activity-back"
          className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 font-medium hover:bg-muted">
          <ArrowLeft className="h-4 w-4" /> Back to the question
        </button>
        <span className="min-w-0 flex-1 truncate text-muted-foreground">{activity.title}</span>
        <button type="button" onClick={() => void toggleFull()} data-testid="mcq-activity-fullscreen"
          aria-label={full || native ? "Exit full screen" : "Full screen"} title={full || native ? "Exit full screen" : "Full screen"}
          className="grid h-8 w-8 place-items-center rounded-md border border-border hover:border-primary/60">
          {full || native ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
        </button>
      </div>
      <iframe
        name={MCQ_EMBED_FRAME}
        title={`${activity.title} — Practice and Play`}
        src={embeddedActivityHref(activity)}
        data-testid="mcq-activity-frame"
        className="min-h-0 w-full flex-1 border-0 bg-background"
        allow="fullscreen; autoplay; encrypted-media; picture-in-picture; clipboard-write"
        allowFullScreen
      />
    </div>
  );
}

export default function McqSolutionMenu({ question, link, activity, onActivityOpenChange }: {
  question: Pick<McqQuestion, "n" | "solution">;
  link: McqActivityLink | null;
  activity: AcademiaActivity | null | undefined;
  /** The page folds its question-number panel while the activity region is open. */
  onActivityOpenChange?: (open: boolean) => void;
}) {
  const [panel, setPanel] = useState<Panel>(null);
  useEffect(() => { setPanel(null); }, [question.n]);
  const activityOpen = panel === "activity";
  const notify = useRef(onActivityOpenChange);
  notify.current = onActivityOpenChange;
  useEffect(() => { notify.current?.(activityOpen); }, [activityOpen]);
  useEffect(() => () => notify.current?.(false), []);

  if (!showSolutionButton({ solution: question.solution, link })) return null;
  const choices = solutionChoices({ solution: question.solution, link, activity });
  const hasFloating = choices.some((c) => c.kind === "floating");
  const playable = choices.some((c) => c.kind === "practice" || c.kind === "play");
  const missing = choices.find((c) => c.kind === "missing");
  const loadingActivity = !!link && activity === undefined;
  const toggle = (p: Exclude<Panel, null>) => setPanel((cur) => (cur === p ? null : p));
  const pill = "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold";

  return (
    <div className="mt-4" data-testid="mcq-solution-menu">
      <div className="flex flex-wrap gap-2">
        {/* Lesson-note solution: Solution opens the Smartboard as before. */}
        {hasFloating && (
          <button type="button" data-testid="mcq-solution" aria-expanded={panel === "floating"} onClick={() => toggle("floating")}
            className={`${pill} ${panel === "floating" ? "border-primary text-primary" : "border-border hover:border-primary"}`}>
            <PenLine className="h-3.5 w-3.5" /> {panel === "floating" ? "Hide solution" : "Solution"}
          </button>
        )}
        {/* Linked activity: the Academia card with Practice / Play. */}
        {link && (
          <button type="button" data-testid={hasFloating ? "mcq-practice-play" : "mcq-solution"} aria-expanded={panel === "activity"}
            onClick={() => toggle("activity")}
            className={`${pill} ${panel === "activity" ? "border-primary text-primary" : "border-border hover:border-primary"}`}>
            {loadingActivity ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PenLine className="h-3.5 w-3.5" />}
            {panel === "activity" ? (hasFloating ? "Hide Practice & Play" : "Hide solution") : hasFloating ? "Practice & Play" : "Solution"}
          </button>
        )}
      </div>
      {panel === "floating" && question.solution && (
        <div className="mt-3"><McqSolutionBoard solution={question.solution} keyId={`${question.n}`} /></div>
      )}
      {panel === "activity" && (
        loadingActivity ? (
          <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Opening…</p>
        ) : playable && activity ? (
          <McqActivityRegion activity={activity} onClose={() => setPanel(null)} />
        ) : missing && missing.kind === "missing" ? (
          <p role="alert" data-testid="solution-missing" className="mt-3 rounded-xl border border-dashed border-border bg-background px-3 py-2 text-sm text-muted-foreground">{missing.message}</p>
        ) : null
      )}
    </div>
  );
}
