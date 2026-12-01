/**
 * Academia Session (next edition): phone-first. One Level bar directly above
 * the video (◀ Beginner / Intermediate / Expert ▶) drives both the video and the
 * activity batch shown; each tier has its own video slot and an honest empty
 * state (no fallback). Phone: one column, video then activities. Laptop: the
 * same order as a compact video column (~25%) beside the carousel (~75%).
 * Real session names as tabs, and a remembered carousel position per person.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { goBack } from "@/lib/nav/navEngine";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams, useSearchParams } from "@/lib/router-compat";
import {
  ArrowLeft,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Compass,
  Copy,
  ImagePlus,
  Link2,
  ListChecks,
  Loader2,
  MonitorPlay,
  Pencil,
  Play,
  School,
  Share2,
  Trash2,
  Trophy,
  Undo2,
  Video,
} from "lucide-react";
import { toast } from "sonner";
import WorkspaceLayout from "@/components/workspace/WorkspaceLayout";
import MediaImg from "@/components/academia/MediaImg";
import ThumbnailPicker from "@/components/academia/ThumbnailPicker";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import AddToMcqDialog from "@/components/academia/AddToMcqDialog";
import { activitySides } from "@/lib/academia/mcq/links";
import { canAddActivityToMcq } from "@/lib/academia/mcq/linkPermissions";
import { savedPracticeYoutube, youtubeEmbedUrl } from "@/lib/academia/youtubeLink";
import GuestLinkDialog from "@/components/guests/GuestLinkDialog";
import ArenaSharesDialog from "@/components/arena/ArenaSharesDialog";
import QuestionVideoEditor from "@/components/coursebuilder/QuestionVideoEditor";
import AdventureAudioSettings from "@/components/academia/AdventureAudioSettings";
import AdventureGameButton from "@/components/academia/AdventureGameButton";
import { listOwnedClasses } from "@/lib/courses/classCourses";
import TierPicker from "@/components/academia/TierPicker";
import TierSwitcher, { TIER_TONE } from "@/components/academia/TierSwitcher";
import { useDefaultTier } from "@/hooks/useDefaultTier";
import { sessionTrail } from "@/hooks/useAcademiaDrillTrail";
import { useAuth } from "@/lib/auth/AuthProvider";
import { drillTrailHref } from "@/lib/academia/drillTrail";
import { rememberDrillTrail } from "@/lib/academia/drillTrailRemote";
import ClassSubjectProgressDialog from "@/components/academia/ClassSubjectProgressDialog";
import {
  CANCEL_REASON_TEXT,
  DEFAULT_TIER,
  NOT_STARTED_LABEL,
  TIERS,
  TIER_LABEL,
  TIER_TARGET_QUESTIONS,
  cancelDecision,
  groupByTier,
  initialSessionTier,
  moveWithinTier,
  sessionTierVideoUrl,
  tierVideo,
  tierVideoPatch,
  tierVideosOf,
  sessionTierEvaluations,
  untieredMarks,
  type AcademiaTier,
  type TierEvaluation,
} from "@/lib/academia/tiers";
import {
  academiaIdOfClass,
  activityVideoLines,
  cancelSessionAttempt,
  cancelState,
  activityRoute,
  addSessionAdventure,
  assignSessionToOwnClass,
  attachSessionLessonNote,
  copySessionLessonNoteToWorkspace,
  deleteFrom,
  listMyWorkspaceNotebooks,
  loadPosition,
  loadSessionContext,
  mediaUrl,
  myAttempts,
  startAttempt,
  syncAttempts,
  reorderActivities,
  saveActivityVideo,
  saveActivityYoutube,
  savePosition,
  uploadAcademiaMedia,
  updateActivity,
  updateSessionDetails,
  type AcademiaActivity,
  type AcademiaAttempt,
  type ActivityKind,
} from "@/lib/academia/api";
import type { VideoLine } from "@/lib/courses/questionVideo";
import { useServerFn } from "@tanstack/react-start";
import QuestionCardFace from "@/components/academia/QuestionCardFace";
import { designAcademiaQuestion, type QuestionDesign } from "@/lib/academia/questionDesign.functions";
import { canManageAcademiaActivity, canManageAcademiaItem, canReorderAcademiaSession } from "@/lib/academia/itemPermissions";

const KIND_LABEL: Record<ActivityKind, string> = {
  game: "Game",
  lesson_note: "Lesson Note",
  smartboard: "Smartboard",
  adventure: "Adventure",
  question: "Question",
  mcq: "Multiple Choice",
};

const TIER_STYLE: Record<AcademiaTier, string> = {
  beginner: "border-success/50 bg-success/15 text-success",
  intermediate: "border-primary/50 bg-primary/15 text-primary",
  expert: "border-destructive/50 bg-destructive/15 text-destructive",
};

/** Three separate tier evaluations for this learner; untouched = "not started yet". */
const TierEvaluationPanel = ({ evals, untiered }: { evals: TierEvaluation[]; untiered?: { count: number; score: number; max: number } }) => (
  <div className="mt-3 rounded-xl bg-muted/40 p-3" aria-label="Your tier evaluations">
    <p className="mb-1.5 text-xs font-semibold">Your evaluation</p>
    <ol className="space-y-1">
      {evals.map((ev) => (
        <li key={ev.tier} className="flex items-center justify-between gap-2 text-xs">
          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${TIER_STYLE[ev.tier]}`}>{TIER_LABEL[ev.tier]}</span>
          <span className={ev.status === "not_started" ? "text-muted-foreground" : "font-medium"}>
            {ev.status === "not_started" ? NOT_STARTED_LABEL : ev.label}
          </span>
        </li>
      ))}
    </ol>
    {!!untiered?.count && (
      <p className="mt-1.5 text-xs text-muted-foreground">Earlier work with no tier: {untiered.score}/{untiered.max}. Counted in Overall only.</p>
    )}
  </div>
);

const DIFFICULTY_STYLE: Record<string, string> = {
  Easy: "border-success/50 bg-success/15 text-success",
  Medium: "border-primary/50 bg-primary/15 text-primary",
  Difficult: "border-destructive/50 bg-destructive/15 text-destructive",
};

/** Embed URL for the session player. Never autoplays: the learner presses play. */
const embedUrl = (url: string): string => {
  const yt = url.match(/(?:youtu\.be\/|v=|embed\/|shorts\/)([\w-]{11})/);
  if (yt) return `https://www.youtube.com/embed/${yt[1]}?rel=0&playsinline=1`;
  const vm = url.match(/vimeo\.com\/(\d+)/);
  if (vm) return `https://player.vimeo.com/video/${vm[1]}`;
  return url;
};
const isDirectVideo = (url: string | null) => !!url && !/youtu|vimeo/.test(url);

type Ctx = NonNullable<Awaited<ReturnType<typeof loadSessionContext>>>;

const AcademiaSessionPage = () => {
  const { sessionId } = useParams<{ sessionId: string }>();
  const key = ["academia-session", sessionId];
  const q = useQuery({ queryKey: key, enabled: !!sessionId, queryFn: () => loadSessionContext(sessionId!) });
  const acadQ = useQuery({
    queryKey: ["academia-of-class", q.data?.klass?.id],
    enabled: !!q.data?.klass?.id,
    queryFn: () => academiaIdOfClass(q.data!.klass!.id),
  });

  return (
    <WorkspaceLayout title={q.data?.session.title ?? "Academia"} collapsibleNav>
      <div className="mx-auto w-full max-w-[1500px] px-2 py-4">
        {q.isLoading ? (
          <div className="flex items-center justify-center gap-2 py-24 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Opening the session…
          </div>
        ) : !q.data ? (
          <div className="flex flex-col items-center gap-3 py-24 text-sm text-muted-foreground">
            This session could not be found.
            <Link to="/academia" className="rounded-full border border-border px-4 py-2">Back to Academia</Link>
          </div>
        ) : (
          <SessionBody
            key={q.data.session.id}
            ctx={q.data}
            academiaId={acadQ.data ?? null}
            academiaSettled={!q.data.klass?.id || acadQ.isFetched}
            queryKey={key}
          />
        )}
      </div>
    </WorkspaceLayout>
  );
};

const SessionBody = ({ ctx, academiaId, academiaSettled, queryKey }: { ctx: Ctx; academiaId: string | null; academiaSettled: boolean; queryKey: unknown[] }) => {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { user } = useAuth();
  const { session, siblings, activities, canBuild } = ctx;
  const s = session as typeof session & { description?: string | null; thumbnail_path?: string | null; created_by?: string | null };
  const canManageSession = ctx.canManageSession ?? canManageAcademiaItem({
    kind: "session", isOrgOwner: ctx.isOrgOwner, userId: user?.id, createdBy: s.created_by,
  });
  const canReorder = canReorderAcademiaSession({ isOrgOwner: ctx.isOrgOwner, userId: user?.id, sessionCreatedBy: s.created_by });
  const activityManageable = (a: AcademiaActivity) => canManageAcademiaActivity({
    isOrgOwner: ctx.isOrgOwner, userId: user?.id, activityCreatedBy: a.created_by, sessionCreatedBy: s.created_by,
  });

  const [editing, setEditing] = useState(false);
  const [thumbFor, setThumbFor] = useState<null | "session" | AcademiaActivity>(null);
  const [assigning, setAssigning] = useState(false);
  const [notePicker, setNotePicker] = useState(false);
  const [guestLink, setGuestLink] = useState(false);
  const [adventurePicker, setAdventurePicker] = useState(false);
  const [mcqPicker, setMcqPicker] = useState(false);
  const [arena, setArena] = useState<null | "share" | "reports">(null);
  const [classes, setClasses] = useState<{ id: string; name: string }[]>([]);
  const [progressOpen, setProgressOpen] = useState(false);

  // One session tier selector (§3). Opens on ?tier= (e.g. from an activity),
  // else the learner's default tier (§4), else Beginner.
  const [params, setParams] = useSearchParams();
  const { tier: defaultTier } = useDefaultTier({ account: true });
  const tier = initialSessionTier(params.get("tier"), defaultTier);
  const setTier = (next: AcademiaTier) => {
    setParams((prev) => { const p = new URLSearchParams(prev); p.set("tier", next); return p; }, { replace: true });
  };
  const videos = tierVideosOf(session);
  const videoUrl = tierVideo(videos, tier);

  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      await qc.invalidateQueries({ queryKey });
    } catch (e) {
      toast.error((e as Error).message || "That didn't save.");
    }
  };

  const context = { topic: ctx.topic?.name, subtopic: ctx.subtopic?.name, session: session.title };
  const openedTrail = useMemo(() => sessionTrail({
    academiaId,
    classId: ctx.klass?.id,
    subjectId: ctx.subject?.id,
    topicId: ctx.topic?.id,
    subtopicId: ctx.subtopic?.id,
    sessionId: session.id,
  }), [academiaId, ctx.klass?.id, ctx.subject?.id, ctx.topic?.id, ctx.subtopic?.id, session.id]);
  const academiaHref = drillTrailHref("/academia", openedTrail);
  useEffect(() => { void listOwnedClasses().then(setClasses).catch(() => setClasses([])); }, []);
  useEffect(() => {
    if (!user?.id || !academiaSettled) return;
    void rememberDrillTrail(user.id, openedTrail, qc);
  }, [user?.id, academiaSettled, openedTrail, qc]);
  const isTeacher = canBuild || classes.length > 0;

  // This person's own record for the session, one evaluation per tier.
  const attemptsQ = useQuery({
    queryKey: ["academia-attempts", session.id],
    queryFn: async () => {
      await syncAttempts(session.id, activities);
      return myAttempts([session.id]);
    },
  });
  const attempts: AcademiaAttempt[] = attemptsQ.data ?? [];
  const tierEvals = sessionTierEvaluations(attempts, session.id);
  const batches = groupByTier(activities);
  const positionQ = useQuery({ queryKey: ["academia-position", session.id], queryFn: () => loadPosition(session.id) });
  const cancelQ = useQuery({ queryKey: ["academia-cancel-state", session.id], queryFn: () => cancelState(session.id) });
  const cancelCheck = cancelQ.data
    ? cancelDecision({
      callerIsLearner: cancelQ.data.caller_is_learner,
      callerIsTeacher: cancelQ.data.caller_is_teacher,
      teacherAssigned: cancelQ.data.teacher_assigned,
      alreadyCancelled: cancelQ.data.already_cancelled,
      hasAttempt: cancelQ.data.has_attempt,
    })
    : null;
  const cancelMine = () => run(async () => {
    if (!confirm("Cancel your attempt at this Session? Every tier's marks here are wiped and removed from your totals. Each Session allows only one cancel.")) return;
    await cancelSessionAttempt(session.id);
    toast.success("Attempt cancelled. You can start this Session again.");
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["academia-attempts"] }),
      qc.invalidateQueries({ queryKey: ["academia-cancel-state", session.id] }),
      qc.invalidateQueries({ queryKey: ["academia-position", session.id] }),
    ]);
  });

  return (
    <>
      {/* Trail */}
      <nav className="mb-4 flex flex-wrap items-center gap-1.5 rounded-full border border-border bg-card/70 px-4 py-2 text-sm text-muted-foreground">
        <button type="button" data-nav-back onClick={() => goBack(academiaHref)}
          className="mr-2 inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-sm font-medium text-foreground hover:border-primary/60 hover:text-primary">
          <ArrowLeft className="h-4 w-4" /> Back
        </button>
        <Link to={academiaHref} className="hover:text-foreground">Academia</Link>
        {[ctx.klass?.name, ctx.subject?.name, ctx.topic?.name, ctx.subtopic?.name].filter(Boolean).map((n, i, arr) => (
          <span key={`${n}-${i}`} className={i === arr.length - 1 ? "text-primary" : ""}>
            <ChevronRight className="mr-1 inline h-3.5 w-3.5" />
            {n}
          </span>
        ))}
      </nav>

      {/* Header */}
      <header className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.25em] text-primary">{ctx.subtopic?.name ?? ctx.topic?.name}</p>
          <h1 className="text-2xl font-semibold leading-tight md:truncate md:text-3xl">{session.title}</h1>
          {s.description && <p className="mt-1 hidden max-w-3xl text-sm text-muted-foreground md:block">{s.description}</p>}
          <p className="mt-1 text-xs text-muted-foreground md:text-sm">{activities.length} activit{activities.length === 1 ? "y" : "ies"} · {TIER_LABEL[tier]}: {batches[tier].length}</p>
        </div>
      </header>

      {/* Session tabs — real names, never "Session 1" */}
      <SessionTabs siblings={siblings} current={session.id} onPick={(id) => navigate(`/academia/session/${id}`)} />

      {/* Level bar directly above the video (same pattern as Mathemagine): opens on
          Beginner (or ?tier= / the learner's default tier) and steps one tier at a
          time ◀ ▶ — Beginner, Intermediate, Expert. The video and the activity
          batch below always follow the selected tier. This is the only ◀ ▶ control. */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2" data-testid="session-tier-bar">
        <p className="text-sm font-semibold">
          Level: <span className={`ml-1 rounded-full border px-2 py-0.5 text-xs ${TIER_TONE[tier]}`}>{TIER_LABEL[tier]}</span>
          <span className="ml-2 text-xs font-normal text-muted-foreground">{TIERS.indexOf(tier) + 1} of {TIERS.length}</span>
        </p>
        <TierSwitcher value={tier} onChange={setTier} label="Session tier" />
      </div>

      {/* Tier videos (§1). Never autoplay: the learner presses play in the
          embedded player. Laptop shows all three tier slots side by side (the
          selected tier highlighted; click a slot's label to switch tier); a phone
          or narrow window shows only the selected tier's video. */}
      <section className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-3" aria-label="Session videos">
        {TIERS.map((t) => (
          <TierVideoCard key={t} tier={t} url={sessionTierVideoUrl({ videoUrl: session.video_url, videos }, t)} title={session.title} active={t === tier}
            onSelect={() => setTier(t)} className={t === tier ? "" : "hidden lg:block"} />
        ))}
      </section>

      <main className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(260px,1fr)_minmax(0,3fr)]">
        {/* Session tools — after the activities on a phone, beside them on a laptop. */}
        <section className="order-2 min-w-0 self-start rounded-2xl border border-border bg-card p-3 lg:order-1" aria-label="Session tools">
          {s.description && (
            <div className="mt-3 rounded-xl bg-muted/40 p-3">
              <p className="text-xs font-semibold">Video description</p>
              <p className="mt-1 text-xs text-muted-foreground">{s.description}</p>
            </div>
          )}
          {canManageSession && (
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setEditing(true)} className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-medium text-primary-foreground">
                <Pencil className="h-3.5 w-3.5" /> Videos & details
              </button>
              <button
                type="button"
                disabled={!academiaId}
                onClick={() => setThumbFor("session")}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border px-3 py-2 text-xs hover:bg-muted"
              >
                <ImagePlus className="h-3.5 w-3.5" /> Thumbnail
              </button>
            </div>
          )}
          {isTeacher && (
            <div className="mt-3 grid grid-cols-3 gap-2" aria-label="Session teacher tools">
              <Button type="button" variant="outline" size="sm" data-feature="assign" className="feature-card h-auto min-h-16 flex-col gap-1" onClick={() => setAssigning(true)}>
                <School className="h-4 w-4" /> Assign
              </Button>
              <Button type="button" variant="outline" size="sm" data-feature="notes" className="feature-card h-auto min-h-16 flex-col gap-1" onClick={() => session.lesson_note_id ? navigate(`/lesson-notes/${session.lesson_note_id}`) : setNotePicker(true)}>
                <BookOpen className="h-4 w-4" /> Note
              </Button>
              <Button type="button" variant="outline" size="sm" data-feature="board" className="feature-card h-auto min-h-16 flex-col gap-1" disabled={!session.lesson_note_id} onClick={() => session.lesson_note_id && navigate(`/smartboard/${session.lesson_note_id}/preview`)}>
                <MonitorPlay className="h-4 w-4" /> Smartboard
              </Button>
              <Button type="button" variant="outline" size="sm" className="h-auto min-h-16 flex-col gap-1" onClick={() => setArena("share")}>
                <Share2 className="h-4 w-4" /> Share Session
              </Button>
              <Button type="button" variant="outline" size="sm" className="h-auto min-h-16 flex-col gap-1" onClick={() => setArena("reports")}>
                <Trophy className="h-4 w-4" /> Reports
              </Button>
            </div>
          )}
          {canBuild && (
            <Button type="button" variant="outline" size="sm" className="mt-2 w-full" onClick={() => setAdventurePicker(true)}>
              <Compass className="mr-2 h-4 w-4" /> Add Adventure
            </Button>
          )}
          {canBuild && (
            <Button type="button" variant="outline" size="sm" className="mt-2 w-full" onClick={() => setMcqPicker(true)}>
              <ListChecks className="mr-2 h-4 w-4" /> Add Multiple Choice
            </Button>
          )}
          {canBuild && (
            <Button type="button" variant="ghost" size="sm" className="mt-2 w-full" onClick={() => setGuestLink(true)}>
              <Link2 className="mr-2 h-4 w-4" /> Session guest link
            </Button>
          )}
          <Button type="button" variant="outline" size="sm" className="mt-2 w-full" disabled={!ctx.subject} onClick={() => setProgressOpen(true)}>
            <Trophy className="mr-2 h-4 w-4" /> {[ctx.klass?.name, ctx.subject?.name].filter(Boolean).join(" · ") || "Class"} progress
          </Button>
          <TierEvaluationPanel evals={tierEvals} untiered={untieredMarks(attempts, session.id)} />
          {cancelQ.data?.has_attempt && !cancelQ.data.caller_is_teacher && (
            cancelCheck?.ok ? (
              <Button type="button" variant="ghost" size="sm" className="mt-1 w-full text-destructive" onClick={cancelMine}>
                <Undo2 className="mr-2 h-4 w-4" /> Cancel my attempt
              </Button>
            ) : cancelCheck && !cancelCheck.ok ? (
              <p className="mt-1 text-center text-[11px] text-muted-foreground">{CANCEL_REASON_TEXT[cancelCheck.reason]}</p>
            ) : null
          )}
          {isTeacher && session.lesson_note_id && (
            <Button type="button" variant="ghost" size="sm" className="mt-1 w-full" onClick={() => run(async () => {
              const copyId = await copySessionLessonNoteToWorkspace(session.lesson_note_id as string);
              toast.success("Lesson note copied to your workspace.");
              navigate(`/lesson-notes/${copyId}`);
            })}>
              <Copy className="mr-2 h-4 w-4" /> Copy note to my workspace
            </Button>
          )}
        </section>

        {/* Activities — only the selected tier's batch (§3). */}
        <section className="order-1 min-w-0 rounded-2xl border border-border bg-card p-3 md:p-4 lg:order-2" aria-label={`${TIER_LABEL[tier]} activities`}>
          {(() => {
            const t = TIERS.indexOf(tier);
            const rows = batches[tier];
            // Positions are remembered across the whole Session, tiers in order.
            const offset = TIERS.slice(0, t).reduce((n, x) => n + batches[x].length, 0);
            const ev = tierEvals[t];
            return (
              <>
                <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-lg font-semibold">
                    <span className={`rounded-full border px-2 py-0.5 text-[11px] ${TIER_STYLE[tier]}`}>{TIER_LABEL[tier]}</span>
                    {rows.length} activit{rows.length === 1 ? "y" : "ies"}
                    {canBuild && rows.length < TIER_TARGET_QUESTIONS && (
                      <span className="text-[11px] font-normal text-muted-foreground">· aim for {TIER_TARGET_QUESTIONS}+ questions</span>
                    )}
                  </h2>
                  <span className="text-xs text-muted-foreground">Your evaluation: {ev.label}</span>
                </header>
                {rows.length ? (
                  <ActivityCarousel
                    key={tier}
                    sessionId={session.id}
                    activities={rows}
                    offset={offset}
                    resumeIndex={positionQ.data ?? null}
                    tierEval={ev}
                    canBuild={canBuild}
                    canReorder={canReorder}
                    canManageActivity={activityManageable}
                    currentUserId={user?.id ?? null}
                    isSchoolAdmin={!!ctx.isOrgOwner}
                    onMove={(id, d) => {
                      // Swap only inside this tier's batch — never across tiers.
                      const move = moveWithinTier(activities, id, d);
                      if (!move) return;
                      run(() => reorderActivities(move.ids, session.id));
                    }}
                    onRemove={(id) => run(() => deleteFrom("academia_activities", id))}
                    onThumb={(a) => academiaId && setThumbFor(a)}
                    academiaId={academiaId}
                    onRefresh={() => qc.invalidateQueries({ queryKey })}
                  />
                ) : (
                  <p className="rounded-xl border border-dashed border-border px-4 py-12 text-center text-sm text-muted-foreground" data-testid="tier-activities-empty">
                    No {TIER_LABEL[tier].toLowerCase()} activities yet.
                  </p>
                )}
              </>
            );
          })()}
        </section>
      </main>

      {adventurePicker && (
        <AdventurePickerDialog
          initialTier={tier}
          onClose={() => setAdventurePicker(false)}
          onPick={(g, tier) => run(async () => {
            await addSessionAdventure({ sessionId: session.id, gameId: g.id, title: g.title || "Adventure", tier });
            toast.success("Adventure added to the Session.");
            setAdventurePicker(false);
          })}
        />
      )}

      {mcqPicker && (
        <McqPickerDialog
          sessionId={session.id}
          initialTier={tier}
          onClose={() => setMcqPicker(false)}
          onPicked={() => run(async () => { setMcqPicker(false); toast.success("Multiple Choice added to the Session."); })}
        />
      )}

      {editing && (
        <DetailsDialog
          initial={{ title: session.title, description: s.description ?? "", videos: { beginner: videos.beginner ?? "", intermediate: videos.intermediate ?? "", expert: videos.expert ?? "" } }}
          canEditName={canManageSession}
          onClose={() => setEditing(false)}
          onSave={(v) =>
            run(async () => {
              await updateSessionDetails(session.id, {
                title: canManageSession ? (v.title.trim() || session.title) : session.title,
                description: v.description.trim() || null,
                ...tierVideoPatch(v.videos),
              });
              setEditing(false);
            })
          }
        />
      )}

      {thumbFor && academiaId && (
        <ThumbnailPicker
          open
          onOpenChange={(v) => !v && setThumbFor(null)}
          academiaId={academiaId}
          label={thumbFor === "session" ? "session" : "activity"}
          title={thumbFor === "session" ? "Video thumbnail" : "Activity picture"}
          videoUrl={thumbFor === "session" ? (videoUrl ?? videos.beginner) : null}
          context={thumbFor === "session" ? context : { ...context, task: `${KIND_LABEL[thumbFor.kind]}: ${thumbFor.title}` }}
          onPicked={(path) =>
            run(() =>
              thumbFor === "session"
                ? updateSessionDetails(session.id, { thumbnail_path: path })
                : updateActivity(thumbFor.id, { thumbnail_path: path }),
            )
          }
        />
      )}

      {assigning && (
        <ClassPickerDialog classes={classes} onClose={() => setAssigning(false)} onPick={(classId) => run(async () => {
          const count = await assignSessionToOwnClass(session.id, classId);
          if (!count) throw new Error("This Session has no assignable questions yet.");
          toast.success(`${count} activit${count === 1 ? "y" : "ies"} assigned.`);
          setAssigning(false);
        })} />
      )}
      {notePicker && (
        <NotePickerDialog current={session.lesson_note_id ?? null} onClose={() => setNotePicker(false)} onPick={(notebookId) => run(async () => {
          await attachSessionLessonNote(session.id, notebookId);
          setNotePicker(false);
        })} />
      )}
      {progressOpen && ctx.subject && (
        <ClassSubjectProgressDialog
          subjectId={ctx.subject.id}
          currentSessionId={session.id}
          onClose={() => setProgressOpen(false)}
          onChanged={() => {
            void qc.invalidateQueries({ queryKey: ["academia-attempts"] });
            void qc.invalidateQueries({ queryKey: ["academia-cancel-state", session.id] });
          }}
        />
      )}
      {isTeacher && <ArenaSharesDialog open={!!arena} onOpenChange={(o) => !o && setArena(null)} mode={arena ?? "reports"} sessionId={session.id} sessionTitle={session.title} />}
      <GuestLinkDialog open={guestLink} onOpenChange={setGuestLink} kind="academia_session" resourceId={session.id} title={session.title} />

    </>
  );
};

/** One tier's video slot: embedded player (click to play) or that tier's empty state. */
const TierVideoCard = ({ tier, url, title, active, onSelect, className = "" }: {
  tier: AcademiaTier; url: string | null; title: string; active: boolean; onSelect?: () => void; className?: string;
}) => (
  <article
    aria-label={`${TIER_LABEL[tier]} video`}
    aria-current={active ? "true" : undefined}
    data-testid={`tier-video-${tier}`}
    className={`min-w-0 rounded-2xl border bg-card p-3 ${active ? "border-primary/60 shadow-[0_0_0_1px_hsl(var(--primary)/0.35)]" : "border-border opacity-80"} ${className}`}
  >
    <h2 className="mb-2 flex items-center gap-2 truncate text-sm font-semibold">
      <Video className="h-4 w-4 shrink-0 text-primary" />
      <button type="button" onClick={onSelect} aria-pressed={active} data-testid={`tier-video-select-${tier}`}
        className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] transition ${active ? TIER_TONE[tier] : "border-border text-muted-foreground hover:bg-muted"}`}>
        {TIER_LABEL[tier]}{active ? " · showing" : " · show activities"}
      </button>
      <span className="truncate">{title}</span>
    </h2>
    <div className="relative aspect-video overflow-hidden rounded-xl border border-border bg-muted">
      {url ? (
        isDirectVideo(url) ? (
          <video key={url} src={url} controls preload="metadata" playsInline className="h-full w-full" />
        ) : (
          <iframe key={url} title={`${title} — ${TIER_LABEL[tier]}`} src={embedUrl(url)} className="h-full w-full"
            loading="lazy" allow="encrypted-media; picture-in-picture; fullscreen" allowFullScreen />
        )
      ) : (
        <div className="flex h-full flex-col items-center justify-center gap-1 px-4 text-center text-xs text-muted-foreground" data-testid="tier-video-empty">
          <Video className="h-5 w-5 opacity-60" />
          No {TIER_LABEL[tier].toLowerCase()} video yet.
        </div>
      )}
    </div>
  </article>
);

const SessionTabs = ({ siblings, current, onPick }: { siblings: { id: string; title: string }[]; current: string; onPick: (id: string) => void }) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>("[data-current='true']")?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [current]);
  const scroll = (d: number) => ref.current?.scrollBy({ left: d * 260, behavior: "smooth" });
  return (
    <div className="flex items-center gap-2">
      <button type="button" onClick={() => scroll(-1)} aria-label="Previous sessions" className="shrink-0 rounded-full border border-border p-1.5 hover:bg-muted">
        <ChevronLeft className="h-4 w-4" />
      </button>
      <div ref={ref} className="flex min-w-0 flex-1 gap-2 overflow-x-auto scroll-smooth pb-1 [scrollbar-width:none]">
        {siblings.map((sib) => (
          <button
            key={sib.id}
            type="button"
            data-current={sib.id === current}
            onClick={() => onPick(sib.id)}
            className={`min-w-[170px] max-w-[240px] shrink-0 truncate rounded-xl border px-4 py-2.5 text-left text-sm font-medium transition ${
              sib.id === current ? "border-primary bg-primary/15 text-foreground shadow-[0_0_0_1px_hsl(var(--primary)/0.4)]" : "border-border bg-card hover:border-primary/40"
            }`}
          >
            {sib.title}
          </button>
        ))}
      </div>
      <button type="button" onClick={() => scroll(1)} aria-label="Next sessions" className="shrink-0 rounded-full border border-border p-1.5 hover:bg-muted">
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  );
};

const CARD_W = 208;

const ActivityCarousel = ({
  sessionId,
  activities,
  offset,
  resumeIndex,
  tierEval,
  canBuild,
  canReorder,
  canManageActivity,
  currentUserId = null,
  isSchoolAdmin = false,
  onMove,
  onRemove,
  onThumb,
  academiaId,
  onRefresh,
}: {
  sessionId: string;
  /** One tier batch only. */
  activities: AcademiaActivity[];
  /** Index of this batch's first card in the whole Session (for resume). */
  offset: number;
  resumeIndex: number | null;
  tierEval: TierEvaluation;
  canBuild: boolean;
  canReorder: boolean;
  canManageActivity: (a: AcademiaActivity) => boolean;
  /** NB-9 Add to MCQ: the signed-in user and whether they are a school admin. */
  currentUserId?: string | null;
  isSchoolAdmin?: boolean;
  onMove: (id: string, d: -1 | 1) => void;
  onRemove: (id: string) => void;
  onThumb: (a: AcademiaActivity) => void;
  academiaId: string | null;
  onRefresh: () => Promise<unknown> | void;
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const restored = useRef(false);
  const saveTimer = useRef<number | undefined>(undefined);
  const [videoFor, setVideoFor] = useState<{ activity: AcademiaActivity; mode: "practice" | "play" } | null>(null);
  const [videoLines, setVideoLines] = useState<VideoLine[]>([]);
  // NB-9: Practice YouTube link + Add to MCQ.
  const [linkFor, setLinkFor] = useState<AcademiaActivity | null>(null);
  const [mcqFor, setMcqFor] = useState<AcademiaActivity | null>(null);
  const resolveAcademiaMedia = useCallback((path: string | null) => mediaUrl(path), []);
  const openVideo = async (activity: AcademiaActivity, mode: "practice" | "play") => {
    setVideoLines(await activityVideoLines(activity.subsection_id));
    setVideoFor({ activity, mode });
  };

  // Return each person to where they last were in this session (tier + card).
  useEffect(() => {
    if (restored.current || !activities.length || resumeIndex === null) return;
    restored.current = true;
    const local = resumeIndex - offset;
    const el = ref.current;
    if (!el || local < 0 || local >= activities.length) return;
    if (local > 0) el.scrollLeft = local * (CARD_W + 12);
    if (offset > 0) el.scrollIntoView({ block: "nearest" });
  }, [activities.length, resumeIndex, offset]);

  const onScroll = () => {
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      const el = ref.current;
      if (el) void savePosition(sessionId, offset + Math.round(el.scrollLeft / (CARD_W + 12)));
    }, 600);
  };
  const remember = (i: number) => void savePosition(sessionId, offset + i);
  // Marks belong to this card's tier only; untouched tiers are "not started yet".
  const statusLabel = (a: AcademiaActivity) => {
    if (!a.assessment_id && !a.link_code && a.kind !== "mcq") return "";
    if (tierEval.status === "not_started") return NOT_STARTED_LABEL;
    return tierEval.label;
  };
  const scroll = (d: number) => ref.current?.scrollBy({ left: d * (CARD_W + 12) * 2, behavior: "smooth" });
  const questionNumber = (i: number) => activities.slice(0, i + 1).filter((x) => x.kind === "question").length;

  // Existing question cards are designed the first time a builder opens them.
  const design = useServerFn(designAcademiaQuestion);
  const designing = useRef(new Set<string>());
  useEffect(() => {
    const todo = activities.filter((a) => a.kind === "question"
      && canManageActivity(a)
      && !(a as AcademiaActivity & { question_design?: unknown }).question_design && !designing.current.has(a.id));
    if (!todo.length) return;
    todo.forEach((a) => designing.current.add(a.id));
    void (async () => {
      for (const a of todo) { try { await design({ data: { activityId: a.id } }); } catch { /* keep plain */ } }
      await onRefresh();
    })();
  }, [activities, canManageActivity, design, onRefresh]);

  if (!activities.length) return null;

  return (
    <div className="relative">
      <button type="button" onClick={() => scroll(-1)} aria-label="Previous activities" className="absolute -left-2 top-1/2 z-10 -translate-y-1/2 rounded-full border border-border bg-background/90 grid h-12 w-12 place-items-center md:h-auto md:w-auto md:p-2 shadow hover:border-primary/50">
        <ChevronLeft className="h-5 w-5" />
      </button>
      <div ref={ref} onScroll={onScroll} className="flex snap-x gap-3 overflow-x-auto scroll-smooth px-6 pb-3">
        {activities.map((a, i) => (
          <article
            key={a.id}
            style={{ width: CARD_W }}
            className="group flex shrink-0 snap-start flex-col overflow-hidden rounded-2xl border border-border bg-gradient-to-b from-muted/40 to-card transition hover:-translate-y-0.5 hover:border-primary/50"
          >
            {a.kind === "question" ? (
              <div className="relative">
                <QuestionCardFace
                  number={questionNumber(i)}
                  design={(a as AcademiaActivity & { question_design?: QuestionDesign | null }).question_design}
                  title={a.title}
                  imagePath={(a as AcademiaActivity & { thumbnail_path?: string | null }).thumbnail_path}
                />
                {a.difficulty && (
                  <span className={`absolute right-2 top-2 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${DIFFICULTY_STYLE[a.difficulty] ?? "border-border bg-background/80"}`}>
                    {a.difficulty}
                  </span>
                )}
              </div>
            ) : (
            <div className="relative aspect-[4/3] bg-muted">
              <MediaImg
                path={(a as AcademiaActivity & { thumbnail_path?: string | null }).thumbnail_path}
                className="h-full w-full object-cover"
                fallback={
                  <div className="flex h-full items-center justify-center bg-gradient-to-br from-primary/20 to-background text-3xl font-semibold text-primary/70">
                    {KIND_LABEL[a.kind][0]}
                  </div>
                }
              />
              <span className="absolute left-2 top-2 flex h-7 w-7 items-center justify-center rounded-full border border-border bg-background/85 text-xs font-semibold">
                {i + 1}
              </span>
              {a.difficulty && (
                <span className={`absolute right-2 top-2 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${DIFFICULTY_STYLE[a.difficulty] ?? "border-border bg-background/80"}`}>
                  {a.difficulty}
                </span>
              )}
            </div>
            )}
            <div className="flex flex-1 flex-col gap-2 p-3">
              <p className="text-[10px] font-semibold uppercase tracking-widest text-primary">{a.kind === "question" ? `Question ${questionNumber(i)}` : KIND_LABEL[a.kind]}</p>
              <p className="line-clamp-2 text-sm font-medium">{a.title}</p>
              <p className="text-xs text-muted-foreground">{statusLabel(a)}</p>
              {a.kind === "mcq" ? (
                <Link
                  to={`/academia/mcq/${a.id}`}
                  onClick={() => remember(i)}
                  className="mt-auto inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-base font-semibold text-primary-foreground md:min-h-0 md:rounded-lg md:text-sm md:font-medium"
                >
                  <Play className="h-4 w-4" /> Start
                </Link>
              ) : a.assessment_id || a.link_code || a.kind === "adventure" ? (
                <Link
                  to={`/academia/activity/${a.id}`}
                  onClick={() => remember(i)}
                  className="mt-auto inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-base font-semibold text-primary-foreground md:min-h-0 md:rounded-lg md:text-sm md:font-medium"
                >
                  <Play className="h-4 w-4" /> Open
                </Link>
              ) : (
                <Link
                  to={activityRoute(a)}
                  onClick={() => remember(i)}
                  className="mt-auto inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-base font-semibold text-primary-foreground md:min-h-0 md:rounded-lg md:text-sm md:font-medium"
                >
                  <Play className="h-4 w-4" /> {a.kind === "game" ? "Play" : "Open"}
                </Link>
              )}
              {canManageActivity(a) && a.kind === "adventure" && (
                <div className="flex items-center gap-1">
                  <div className="min-w-0 flex-1"><AdventureGameButton activityId={a.id} gameId={a.game_id ?? null} /></div>
                  <AdventureAudioSettings activityId={a.id} gameId={a.game_id ?? null} adventureId={a.ref_id ?? null} />
                </div>
              )}
              {canManageActivity(a) && a.kind !== "adventure" && a.kind !== "mcq" && (
                <div className="grid grid-cols-2 gap-1">
                  <Button type="button" size="sm" variant="outline" className="h-8 text-xs" onClick={() => void openVideo(a, "practice")} disabled={!a.subsection_id}>Add Practice video</Button>
                  <Button type="button" size="sm" variant="outline" className="h-8 text-xs" onClick={() => void openVideo(a, "play")} disabled={!a.game_id || !a.subsection_id}>Add Play video</Button>
                  {/* NB-9: a YouTube link for Practice only (no timeline, no autoplay). */}
                  <Button type="button" size="sm" variant="outline" className="col-span-2 h-8 text-xs" data-testid="add-practice-link" onClick={() => setLinkFor(a)} disabled={!a.assessment_id}>
                    {savedPracticeYoutube(a) ? "Practice link ✓ (edit)" : "Add Practice link"}
                  </Button>
                </div>
              )}
              {canAddActivityToMcq({ userId: currentUserId, isSchoolAdmin }, a) && activitySides(a).length > 0 && (
                <Button type="button" size="sm" variant="outline" className="h-8 text-xs" data-testid="card-add-to-mcq" onClick={() => setMcqFor(a)}>
                  <ListChecks className="mr-1 h-3.5 w-3.5" /> Add to MCQ
                </Button>
              )}
              {(canReorder || canManageActivity(a)) && (
                <div className="flex items-center justify-between border-t border-border pt-2 text-muted-foreground">
                  <button type="button" onClick={() => onMove(a.id, -1)} disabled={!canReorder || i === 0} aria-label="Move left" className="rounded p-1 hover:bg-muted disabled:opacity-30">
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button type="button" onClick={() => onThumb(a)} disabled={!canManageActivity(a)} aria-label="Change picture" className="rounded p-1 hover:bg-muted disabled:opacity-30">
                    <ImagePlus className="h-4 w-4" />
                  </button>
                  <button type="button" onClick={() => canManageActivity(a) && confirm(`Remove "${a.title}"?`) && onRemove(a.id)} disabled={!canManageActivity(a)} aria-label="Remove" className="rounded p-1 hover:bg-muted hover:text-destructive disabled:opacity-30">
                    <Trash2 className="h-4 w-4" />
                  </button>
                  <button type="button" onClick={() => onMove(a.id, 1)} disabled={!canReorder || i === activities.length - 1} aria-label="Move right" className="rounded p-1 hover:bg-muted disabled:opacity-30">
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              )}
            </div>
          </article>
        ))}
      </div>
      <button type="button" onClick={() => scroll(1)} aria-label="Next activities" className="absolute -right-2 top-1/2 z-10 -translate-y-1/2 rounded-full border border-border bg-background/90 grid h-12 w-12 place-items-center md:h-auto md:w-auto md:p-2 shadow hover:border-primary/50">
        <ChevronRight className="h-5 w-5" />
      </button>
      {linkFor && (
        <PracticeLinkDialog activity={linkFor} onClose={() => setLinkFor(null)} onSaved={() => { setLinkFor(null); void onRefresh(); }} />
      )}
      {mcqFor && <AddToMcqDialog activityId={mcqFor.id} sides={activitySides(mcqFor)} onClose={() => setMcqFor(null)} />}
      {videoFor && academiaId && (
        <QuestionVideoEditor
          open
          onOpenChange={(open) => !open && setVideoFor(null)}
          courseId={academiaId}
          blockId={videoFor.activity.id}
          questionId={videoFor.activity.id}
          questionLabel={`${videoFor.mode === "practice" ? "Practice" : "Play"} — ${videoFor.activity.title}`}
          lines={videoLines}
          config={(videoFor.mode === "practice" ? videoFor.activity.practice_video : videoFor.activity.play_video) ?? null}
          uploadMedia={(file) => uploadAcademiaMedia(academiaId, file, `${videoFor.mode}-video`)}
          resolveMedia={resolveAcademiaMedia}
          onPersistSave={(config) => saveActivityVideo(videoFor.activity.id, videoFor.mode, config)}
          onPersistRemove={() => saveActivityVideo(videoFor.activity.id, videoFor.mode, null)}
          onSaved={() => { void onRefresh(); }}
        />
      )}
    </div>
  );
};

/** NB-9: paste a YouTube link for this activity's Practice (never Play). */
const PracticeLinkDialog = ({ activity, onClose, onSaved }: { activity: AcademiaActivity; onClose: () => void; onSaved: () => void }) => {
  const [text, setText] = useState(savedPracticeYoutube(activity) ?? "");
  const [busy, setBusy] = useState(false);
  const embed = youtubeEmbedUrl(text);
  const save = async (value: string | null) => {
    setBusy(true);
    try {
      await saveActivityYoutube(activity.id, value);
      toast.success(value ? "Practice link saved. Students can open it beside the Smartboard." : "Practice link removed.");
      onSaved();
    } catch (e) {
      toast.error((e as Error).message || "The link could not be saved.");
    } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Practice link — {activity.title}</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">Paste a YouTube address. Students open it beside the Smartboard in Practice; it is not shown in Play and never plays by itself.</p>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" aria-label="YouTube link"
          className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm" />
        {text.trim() && !embed && <p className="text-xs text-destructive" role="alert">That is not a YouTube video link.</p>}
        <div className="flex justify-between gap-2">
          {savedPracticeYoutube(activity) ? <Button type="button" variant="ghost" onClick={() => void save(null)} disabled={busy}>Remove link</Button> : <span />}
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="button" onClick={() => void save(text)} disabled={busy || !embed}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save link</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

const ClassPickerDialog = ({ classes, onClose, onPick }: { classes: { id: string; name: string }[]; onClose: () => void; onPick: (id: string) => void }) => (
  <Dialog open onOpenChange={(open) => !open && onClose()}>
    <DialogContent className="max-w-md">
      <DialogHeader><DialogTitle>Assign Session activities</DialogTitle></DialogHeader>
      <div className="max-h-80 space-y-2 overflow-y-auto">
        {classes.length ? classes.map((row) => (
          <Button key={row.id} type="button" variant="outline" className="w-full justify-start" onClick={() => onPick(row.id)}>
            <School className="mr-2 h-4 w-4" /> {row.name}
          </Button>
        )) : <p className="py-8 text-center text-sm text-muted-foreground">Create a class in this workspace first.</p>}
      </div>
    </DialogContent>
  </Dialog>
);

const NotePickerDialog = ({ current, onClose, onPick }: { current: string | null; onClose: () => void; onPick: (id: string | null) => void }) => {
  const q = useQuery({ queryKey: ["my-workspace-notes"], queryFn: listMyWorkspaceNotebooks });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Assign lesson note and Smartboard</DialogTitle></DialogHeader>
        <div className="max-h-80 space-y-2 overflow-y-auto">
          {current && <Button type="button" variant="ghost" className="w-full justify-start text-destructive" onClick={() => onPick(null)}>Remove current note</Button>}
          {(q.data ?? []).map((row) => (
            <Button key={row.id} type="button" variant={row.id === current ? "secondary" : "outline"} className="w-full justify-start" onClick={() => onPick(row.id)}>
              <BookOpen className="mr-2 h-4 w-4" /> {row.title}
            </Button>
          ))}
          {!q.isLoading && !q.data?.length && <p className="py-8 text-center text-sm text-muted-foreground">No lesson notes in this workspace.</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
};

const DetailsDialog = ({
  initial,
  canEditName = true,
  onClose,
  onSave,
}: {
  initial: { title: string; description: string; videos: Record<AcademiaTier, string> };
  canEditName?: boolean;
  onClose: () => void;
  onSave: (v: { title: string; description: string; videos: Record<AcademiaTier, string> }) => void;
}) => {
  const [v, setV] = useState(initial);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Session details</DialogTitle>
        </DialogHeader>
        <label className="grid gap-1 text-sm">
          Session name
          <input
            value={v.title}
            disabled={!canEditName}
            onChange={(e) => setV({ ...v, title: e.target.value })}
            aria-readonly={!canEditName}
            className="min-h-11 rounded-lg border border-input bg-background px-3 py-2 text-base disabled:opacity-60 md:min-h-0 md:text-sm"
          />
        </label>
        <fieldset className="grid gap-2 text-sm">
          <legend className="mb-1">Videos — one per tier (YouTube, Vimeo or a video file)</legend>
          {TIERS.map((t) => (
            <label key={t} className="grid gap-1">
              <span className="flex items-center gap-2">
                <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${TIER_STYLE[t]}`}>{TIER_LABEL[t]}</span>
                <span className="text-xs text-muted-foreground">Leave empty to show “No {TIER_LABEL[t].toLowerCase()} video yet”.</span>
              </span>
              <input aria-label={`${TIER_LABEL[t]} video link`} value={v.videos[t]} onChange={(e) => setV({ ...v, videos: { ...v.videos, [t]: e.target.value } })} className="rounded-lg border border-input bg-background px-3 py-2" />
            </label>
          ))}
        </fieldset>
        <label className="grid gap-1 text-sm">
          Description
          <textarea rows={3} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} className="rounded-lg border border-input bg-background px-3 py-2" />
        </label>
        <button type="button" onClick={() => onSave(v)} className="justify-self-end rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">
          Save
        </button>
      </DialogContent>
    </Dialog>
  );
};

export default AcademiaSessionPage;

/** Add Multiple Choice: pick one of this subject's papers, then the one or two
 *  questions to copy into the Session as a standalone MCQ card. */
const McqPickerDialog = ({ sessionId, initialTier = DEFAULT_TIER, onClose, onPicked }: { sessionId: string; initialTier?: AcademiaTier; onClose: () => void; onPicked: () => void }) => {
  const [papers, setPapers] = useState<import("@/lib/academia/mcq/api").McqPaper[] | null>(null);
  const [paperId, setPaperId] = useState("");
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [tier, setTier] = useState<AcademiaTier>(initialTier);
  useEffect(() => {
    void import("@/lib/academia/mcq/api").then(async (m) => {
      const sid = await m.sessionSubjectId(sessionId);
      setPapers(sid ? await m.listPapers(sid) : []);
    }).catch(() => setPapers([]));
  }, [sessionId]);
  const paper = (papers ?? []).find((p) => p.id === paperId) ?? null;
  const toggle = (n: number) => setPicked((prev) => {
    const next = new Set(prev);
    if (next.has(n)) next.delete(n); else next.add(n);
    return next;
  });
  const save = async () => {
    if (!paper || picked.size === 0) return;
    setBusy(true);
    try {
      const m = await import("@/lib/academia/mcq/api");
      await m.assignPaperToSession(sessionId, paper, [...picked].sort((a, b) => a - b), tier);
      onPicked();
    } catch (e) { toast.error((e as Error).message || "Couldn't add the questions."); }
    finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle>Add Multiple Choice</DialogTitle></DialogHeader>
        <p className="text-xs text-muted-foreground">Pick a paper of this subject, then the question(s) to copy into the Session. Students answer them on their own card and are marked automatically.</p>
        {papers === null ? (
          <div className="py-8 text-center text-sm text-muted-foreground"><Loader2 className="mr-2 inline h-4 w-4 animate-spin" /> Loading…</div>
        ) : papers.length === 0 ? (
          <p className="rounded-md border border-dashed border-border p-6 text-center text-sm text-muted-foreground">No multiple-choice papers yet. Add one from the subject's ⋯ menu first.</p>
        ) : (
          <div className="space-y-3">
            <div className="space-y-1.5">
              {papers.map((p) => (
                <Button key={p.id} type="button" variant={paperId === p.id ? "default" : "outline"} className="h-auto w-full flex-col items-start py-2"
                  onClick={() => { setPaperId(p.id); setPicked(new Set()); }}>
                  <span className="font-medium">{p.title}</span>
                  <span className="text-xs opacity-80">{p.questions.length} questions</span>
                </Button>
              ))}
            </div>
            {paper && (
              <div className="space-y-1.5">
                <TierPicker value={tier} onChange={setTier} />
                <p className="text-xs font-semibold">Questions to add ({picked.size} picked)</p>
                <div className="max-h-64 space-y-1 overflow-y-auto rounded-md border border-border p-2">
                  {paper.questions.map((q) => (
                    <label key={q.n} className="flex cursor-pointer items-start gap-2 rounded px-1 py-1 text-sm hover:bg-muted">
                      <input type="checkbox" checked={picked.has(q.n)} onChange={() => toggle(q.n)} className="mt-1" />
                      <span><b>{q.n}.</b> {q.text}</span>
                    </label>
                  ))}
                </div>
                <Button type="button" className="w-full" disabled={busy || picked.size === 0} onClick={() => void save()}>
                  {busy ? "Adding…" : `Add ${picked.size || ""} question${picked.size === 1 ? "" : "s"} to ${TIER_LABEL[tier]}`}
                </Button>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

const AdventurePickerDialog = ({ initialTier = DEFAULT_TIER, onClose, onPick }: { initialTier?: AcademiaTier; onClose: () => void; onPick: (g: { id: string; title: string }, tier: AcademiaTier) => void }) => {
  const [rows, setRows] = useState<{ id: string; title: string; subtopic?: string | null }[] | null>(null);
  const [tier, setTier] = useState<AcademiaTier>(initialTier);
  useEffect(() => {
    void import("@/lib/adventures/classAdventureLinks")
      .then((m) => m.listLinkableAdventures())
      .then((g) => setRows(g as any))
      .catch(() => setRows([]));
  }, []);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle>Add Adventure</DialogTitle></DialogHeader>
        <p className="text-xs text-muted-foreground">Pick one of your video Adventures. Questions are assigned to its progress bars from the lesson note Assign window.</p>
        <TierPicker value={tier} onChange={setTier} />
        {rows === null ? (
          <div className="py-8 text-center text-sm text-muted-foreground"><Loader2 className="mr-2 inline h-4 w-4 animate-spin" /> Loading…</div>
        ) : rows.length === 0 ? (
          <p className="rounded-md border border-dashed border-border p-6 text-center text-sm text-muted-foreground">No Adventures yet. Build one in My Adventures first.</p>
        ) : (
          <div className="space-y-1.5">
            {rows.map((g) => (
              <Button key={g.id} type="button" variant="outline" className="h-auto w-full flex-col items-start py-2" onClick={() => onPick(g, tier)}>
                <span className="font-medium">{g.title || "Adventure"}</span>
                {g.subtopic && <span className="text-xs text-muted-foreground">{g.subtopic}</span>}
              </Button>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};
