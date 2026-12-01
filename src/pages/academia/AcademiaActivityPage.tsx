/**
 * One Academia question card, opened: Practice and, when a Game is attached,
 * Play. Both open DIRECTLY for the signed-in learner — no guest links.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useParams } from "@/lib/router-compat";
import { Gamepad2, Loader2, PenLine } from "lucide-react";
import { toast } from "sonner";
import WorkspaceLayout from "@/components/workspace/WorkspaceLayout";
import AcademiaTopBar from "@/components/academia/AcademiaTopBar";
import AddQuestionGameButton from "@/components/academia/AddQuestionGameButton";
import TierSwitcher from "@/components/academia/TierSwitcher";
import { normalizeTier } from "@/lib/academia/tiers";
import { academiaIdOfClass, enterActivity, loadActivity, loadSessionContext, startAttempt } from "@/lib/academia/api";
import QuestionCardFace from "@/components/academia/QuestionCardFace";
import type { QuestionDesign } from "@/lib/academia/questionDesign.functions";
import { useMcqEmbed } from "@/lib/academia/mcq/embed";
import ActivityVideoChoices from "@/components/academia/ActivityVideoChoices";
import { loadMcqLinkAccess } from "@/lib/academia/mcq/links";

const AcademiaActivityPage = () => {
  const { activityId } = useParams<{ activityId: string }>();
  const navigate = useNavigate();
  const [busy, setBusy] = useState<"practice" | "play" | null>(null);
  // NB-9: opened from an MCQ question's Solution, inside the Smartboard region.
  const mcqEmbed = useMcqEmbed();
  const q = useQuery({ queryKey: ["academia-activity", activityId], enabled: !!activityId, queryFn: () => loadActivity(activityId!) });
  const a = q.data;
  // The activity's own editor: its creator or a school admin adds the Practice video here.
  const editQ = useQuery({
    queryKey: ["academia-activity-edit", activityId],
    enabled: !!activityId && !!a && !mcqEmbed && a.kind === "question",
    queryFn: async () => {
      const access = await loadMcqLinkAccess(activityId!);
      if (!access.canAdd) return { canEdit: false, academiaId: null as string | null };
      const ctx = await loadSessionContext(a!.session_id).catch(() => null);
      const classId = (ctx as { klass?: { id?: string } | null } | null)?.klass?.id;
      return { canEdit: true, academiaId: classId ? await academiaIdOfClass(classId) : null };
    },
  });
  const isAdventure = a?.kind === "adventure";
  const direct = !!a?.assessment_id || isAdventure;
  const hasPlay = !!a?.game_id;
  // The activity sits in one tier batch; switching tier goes back to the
  // Session showing that tier's video and questions together (§3).
  const tier = normalizeTier((a as { tier?: string | null } | undefined)?.tier);
  const sessionUrl = (t: string) => (a ? `/academia/session/${a.session_id}?tier=${t}` : "/academia");

  const openAdventure = async () => {
    if (!a) return;
    setBusy("play");
    try {
      const entry = await enterActivity(a.id);
      if (!entry.ready || !entry.class_id) throw new Error("Ask your teacher to add this Adventure again.");
      navigate(`/academia/adventure/${a.id}`);
    } catch (e) {
      toast.error((e as Error).message || "This Adventure could not be opened.");
      setBusy(null);
    }
  };

  const open = async (mode: "practice" | "play") => {
    if (!a) return;
    setBusy(mode);
    try {
      const entry = await enterActivity(a.id);
      if (!entry.ready || !entry.class_id) throw new Error("Ask your teacher to assign this question again.");
      void startAttempt(a.session_id, mode, a.id);
      if (mode === "practice") {
        const qs = new URLSearchParams({ academia: a.id });
        navigate(`/academia/practice/${entry.class_id}/${entry.assessment_id}?${qs.toString()}`);
      } else {
        const qs = new URLSearchParams({ classId: entry.class_id, academia: a.id });
        navigate(`/game/play/${entry.game_id}?${qs.toString()}`);

      }
    } catch (e) {
      toast.error((e as Error).message || "This question could not be opened.");
      setBusy(null);
    }
  };

  return (
    <WorkspaceLayout title={a?.title ?? "Academia"} collapsibleNav>
      <div className={`mx-auto w-full max-w-4xl px-2 ${mcqEmbed ? "py-2" : "py-6"}`}>
        {!mcqEmbed && (
          <AcademiaTopBar
            back={a ? sessionUrl(tier) : "/academia"}
            crumbs={[{ label: "Academia", to: "/academia" }, ...(a ? [{ label: "Session", to: sessionUrl(tier) }, { label: a.title }] : [])]}
            right={a ? <TierSwitcher value={tier} onChange={(t) => navigate(sessionUrl(t))} /> : null}
          />
        )}
        {q.isLoading ? (
          <div className="flex items-center gap-2 py-24 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Opening…</div>
        ) : !a ? (
          <p className="py-24 text-center text-sm text-muted-foreground">This activity could not be found.</p>
        ) : !direct ? (
          <p className="rounded-xl border border-dashed border-border px-4 py-16 text-center text-sm text-muted-foreground">
            This question was assigned the old way. Ask the teacher to assign it to this Session again.
          </p>
        ) : isAdventure ? (
          <div className="relative mx-auto max-w-md text-center">
            {/* NB-9: Add game → Add to MCQ also works for an Adventure. */}
            <div className="absolute right-0 top-0 z-10">
              <AddQuestionGameButton activityId={a.id} variant="menu" addToMcq={!mcqEmbed} />
            </div>
            <h1 className="mb-4 px-10 text-2xl font-semibold">{a.title}</h1>
            <button type="button" disabled={!!busy} onClick={() => void openAdventure()}
              className="flex w-full flex-col items-center gap-3 rounded-2xl border border-border bg-card p-10 transition hover:-translate-y-0.5 hover:border-primary/60 disabled:opacity-60">
              {busy ? <Loader2 className="h-10 w-10 animate-spin text-primary" /> : <Gamepad2 className="h-10 w-10 text-primary" />}
              <span className="text-lg font-semibold">Play Adventure</span>
              <span className="text-sm text-muted-foreground">Watch and solve at each checkpoint</span>
            </button>
          </div>
        ) : (
          <>
            <h1 className="sr-only">{a.title}</h1>
            <div className="relative mb-6">
              <QuestionCardFace
                size="hero"
                title={a.title}
                design={(a as typeof a & { question_design?: QuestionDesign | null }).question_design}
                imagePath={(a as typeof a & { thumbnail_path?: string | null }).thumbnail_path}
              />
              {/* Add Game (Floating Numbers questions) and, NB-9, Add to MCQ. */}
              {a.kind === "question" ? (
                <div className="absolute right-3 top-3 z-10">
                  <AddQuestionGameButton activityId={a.id} variant="menu" addToMcq={!mcqEmbed} />
                </div>
              ) : null}
            </div>
            <div className={`grid gap-4 ${hasPlay ? "sm:grid-cols-2" : "max-w-md"}`}>
              <button type="button" disabled={!!busy} onClick={() => void open("practice")}
                className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-card p-10 transition hover:-translate-y-0.5 hover:border-primary/60 disabled:opacity-60">
                {busy === "practice" ? <Loader2 className="h-10 w-10 animate-spin text-primary" /> : <PenLine className="h-10 w-10 text-primary" />}
                <span className="text-lg font-semibold">Practice</span>
                <span className="text-sm text-muted-foreground">Solve the question</span>
              </button>
              {hasPlay && (
                <button type="button" disabled={!!busy} onClick={() => void open("play")}
                  className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-card p-10 transition hover:-translate-y-0.5 hover:border-primary/60 disabled:opacity-60">
                  {busy === "play" ? <Loader2 className="h-10 w-10 animate-spin text-primary" /> : <Gamepad2 className="h-10 w-10 text-primary" />}
                  <span className="text-lg font-semibold">Play</span>
                  <span className="text-sm text-muted-foreground">Play the Game</span>
                </button>
              )}
            </div>
            {editQ.data?.canEdit && (
              <div className="mt-6 max-w-md">
                <ActivityVideoChoices activity={a} academiaId={editQ.data.academiaId} onChanged={() => void q.refetch()} />
              </div>
            )}
          </>
        )}
      </div>
    </WorkspaceLayout>
  );
};

export default AcademiaActivityPage;
