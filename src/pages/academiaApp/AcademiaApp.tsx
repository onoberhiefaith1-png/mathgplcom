import MyAccount from "./MyAccount";
import { inActivityChain } from "@/lib/academia/activityOrder";
/**
 * The standalone, offline Academia app. No login: every visitor is a student
 * with a device identity. Content comes from the on-device store; marking runs
 * on the device; attempts sync when a connection returns.
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, Download, X, Sun, Moon, Palette, Search, Wifi, WifiOff, Youtube, BarChart3, Home, BookOpen, History, School, Pencil } from "lucide-react";
import { isImmersiveView } from "@/lib/academia/immersiveView";
import { HomeScreen, HistoryScreen, EvaluationScreen, ReviewScreen } from "@/pages/academiaApp/AcademiaScreens";
import { ChangeClassSubject, LearnPastQuestionClasses, LearnPastQuestionSubjects, LearnPastQuestionPapers } from "@/pages/academiaApp/LearnPastQuestions";
import { ACADEMIA_APP_NAV, academiaAppHeaderTitle, isPastQuestionsViewKind } from "@/pages/academiaApp/academiaAppNav";
import {
  findPastQuestionClass, findPastQuestionSubject, loadPastQuestionsResume, resolvePastQuestionsResume, savePastQuestionsResume,
  type PastQuestionsResume, type PastQuestionsStep,
} from "@/lib/offline/pastQuestions";
import { ensureAttempt, recordMarks, removeAttempt, recoverAttempt, currentAttempt, classifyAttemptTier, type SessionAttempt, type SessionContext } from "@/lib/offline/evaluation";
import {
  allAttempts, allSessionAttempts, saveSessionAttempt, getKv, setKv, deviceId, getAdded, getCatalogue, saveAttempt, saveCatalogue, setAdded,
  type Catalogue, type PackActivity, type PackSchool, type PackSession, type LocalAttempt,
} from "@/lib/offline/academiaStore";
import { markLine } from "@/lib/offline/marking";
import { registerAcademiaSW } from "@/lib/offline/registerAcademiaSW";
import { UpdateAppButton } from "@/components/common/UpdateAppButton";
import { runUpdateApp, updateButtonLabel, type UpdateButtonState } from "@/lib/appUpdate";
const AcademiaAppCatalog = lazy(() => import("./AcademiaAppCatalog"));
import { installTargetFor, isInstalledApp, type InstallTarget } from "@/lib/offline/installTarget";
import { currentAppWindow } from "@/lib/install/appInstallPages";
import { offlineMediaUrl, prepareOffline, resumeMissingMedia, type OfflineReadiness } from "@/lib/offline/prepareOffline";
import IosInstallGuide from "@/components/site/IosInstallGuide";
import OfflineMcq from "@/pages/academiaApp/OfflineMcq";
import { activityNotReadyReason, isActivityReady } from "@/lib/offline/activityReady";
import { fetchRemoteVersion, syncIfStale, updateFailedMessage } from "@/lib/offline/packSync";
import type { OfflinePaper } from "@/lib/offline/extendedActivities";
import type { PackSubject } from "@/lib/offline/academiaStore";
import OfflineActivity from "@/pages/academiaApp/OfflineActivity";
import { summariseAttempts } from "@/lib/offline/results";
import { sessionPlaySequence } from "@/lib/academia/playSequence";
import { getReady, getReadyAt } from "@/lib/offline/getReady";
import { GameLoadingScreen } from "@/components/gameslate/GameLoadingScreen";
import { RefreshCw } from "lucide-react";
import TierSwitcher, { TIER_TONE } from "@/components/academia/TierSwitcher";
import PerformanceTabs from "@/components/academia/PerformanceTabs";
import type { PerformanceView } from "@/lib/academia/evaluationScore";
import LearningPreferences from "@/components/academia/LearningPreferences";
import { useDefaultTier } from "@/hooks/useDefaultTier";
import { TIERS, TIER_LABEL, isTier, normalizeTier, sessionTierVideoUrl, tierBatch, type AcademiaTier } from "@/lib/academia/tiers";
import { PRACTICE_THUMB_BUTTON } from "@/lib/ui/thumbTargets";
import { popView, pushView } from "@/lib/nav/viewTrail";

type MmPalette = "ocean" | "sunset" | "forest";
const MM_PALETTES: { id: MmPalette; label: string; swatch: string }[] = [
  { id: "ocean", label: "Ocean & Gold (default)", swatch: "linear-gradient(90deg,#1e4fd8,#fbbf24)" },
  { id: "sunset", label: "Sunset Coral", swatch: "linear-gradient(90deg,#e8475f,#ff9f43)" },
  { id: "forest", label: "Forest Mint", swatch: "linear-gradient(90deg,#0f766e,#a3e635)" },
];

type View =
  | { k: "papers"; subject: PackSubject }
  | { k: "paper"; subject: PackSubject; paper: OfflinePaper; fromPq?: { school: PackSchool; classId: string; subjectId: string }; startN?: number }
  | { k: "past-questions"; school: PackSchool }
  | { k: "past-questions-subjects"; school: PackSchool; classId: string }
  | { k: "past-questions-papers"; school: PackSchool; classId: string; subjectId: string }
  | { k: "home" }
  | { k: "results" }
  | { k: "history" }
  | { k: "evaluation" }
  | { k: "account" }
  | { k: "schools" }
  | { k: "catalog" }
  | { k: "learn" }
  | { k: "review"; attempt: SessionAttempt }
  | { k: "school"; school: PackSchool }
  | { k: "session"; school: PackSchool; session: PackSession; trail: string }
  | { k: "activity"; school: PackSchool; session: PackSession; trail: string; activity: PackActivity; mode: "practice" | "play" };

/** One identity per view: revisiting it is the same step, not a new one. */
export const appViewKey = (v: View): string => {
  switch (v.k) {
    case "papers": return `papers:${v.subject.id}`;
    case "paper": return `paper:${v.paper.id}`;
    case "past-questions": return `past-questions:${v.school.id}`;
    case "past-questions-subjects": return `past-questions-subjects:${v.school.id}:${v.classId}`;
    case "past-questions-papers": return `past-questions-papers:${v.school.id}:${v.classId}:${v.subjectId}`;
    case "review": return `review:${(v.attempt as { id?: string }).id ?? ""}`;
    case "school": return `school:${v.school.id}`;
    case "session": return `session:${v.session.id}`;
    case "activity": return `activity:${v.activity.id}:${v.mode}`;
    default: return v.k;
  }
};

/** The view above one opened with nothing behind it. */
const appParentView = (v: View): View | null =>
  v.k === "home" ? null
    : v.k === "activity" ? { k: "session", school: v.school, session: v.session, trail: v.trail }
      : v.k === "session" ? { k: "school", school: v.school }
        : v.k === "review" ? { k: "history" }
          : v.k === "paper" ? (v.fromPq
              ? { k: "past-questions-papers" as const, school: v.fromPq.school, classId: v.fromPq.classId, subjectId: v.fromPq.subjectId }
              : { k: "papers" as const, subject: v.subject })
            : v.k === "past-questions-papers" ? { k: "past-questions-subjects", school: v.school, classId: v.classId }
              : v.k === "past-questions-subjects" ? { k: "past-questions", school: v.school }
                : v.k === "past-questions" ? { k: "school", school: v.school }
                  : { k: "home" };

function pastQuestionsView(school: PackSchool, step: PastQuestionsStep): View {
  if (step.k === "classes") return { k: "past-questions", school };
  if (step.k === "subjects") return { k: "past-questions-subjects", school, classId: step.classId };
  if (step.k === "papers") return { k: "past-questions-papers", school, classId: step.classId, subjectId: step.subjectId };
  const cls = findPastQuestionClass(school, step.classId);
  const subject = cls ? findPastQuestionSubject(cls, step.subjectId) : null;
  const paper = subject ? (subject.papers ?? []).find((p) => p.id === step.paperId) : null;
  if (!subject || !paper) return { k: "past-questions-papers", school, classId: step.classId, subjectId: step.subjectId };
  return { k: "paper", subject, paper, fromPq: { school, classId: step.classId, subjectId: step.subjectId }, startN: step.startN };
}

type InstallEvent = Event & { prompt: () => Promise<void> };

async function refresh(): Promise<Catalogue | null> {
  try {
    const r = await fetch("/api/public/academia-pack", { cache: "no-store" });
    if (!r.ok) return null;
    const c = (await r.json()) as Catalogue;
    await saveCatalogue(c);
    return c;
  } catch {
    return null;
  }
}

async function syncAttempts() {
  const pending = (await allAttempts()).filter((a) => !a.synced);
  if (!pending.length) return;
  try {
    const r = await fetch("/api/public/academia-sync", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ deviceId: await deviceId(), attempts: pending }),
    });
    if (!r.ok) return;
    const { synced } = (await r.json()) as { synced: string[] };
    for (const a of pending) if (synced.includes(a.id)) await saveAttempt({ ...a, synced: true });
  } catch { /* stay queued */ }
}

type SessionHit = { school: PackSchool; session: PackSession; trail: string; ctx: SessionContext; path: [number, number, number, number] };
function sessionIndex(cat: Catalogue | null) {
  const m = new Map<string, SessionHit>();
  for (const school of cat?.schools ?? []) school.classes.forEach((c, ci) => c.subjects.forEach((sub, si) => sub.topics.forEach((t, ti) => t.subtopics.forEach((st, ui) => st.sessions.forEach((session) => {
    const activityMax: Record<string, number> = {};
    for (const a of session.activities) {
      const board = a.board ?? a.game?.board ?? null;
      activityMax[a.id] = board ? board.totalMarks : a.lines.slice(1).reduce((n, l) => n + l.marks, 0);
    }
    const trail = `${c.name} · ${sub.name} · ${t.name} · ${st.name}`;
    m.set(session.id, { school, session, trail, path: [ci, si, ti, ui], ctx: {
      sessionId: session.id, sessionTitle: session.title, trail, schoolId: school.id, classId: c.id,
      subjectId: sub.id, subjectName: sub.name, topicId: t.id, topicName: t.name, subtopicId: st.id, subtopicName: st.name, activityMax,
    } });
  }))))); 
  return m;
}

const sessionsOf = (s: PackSchool) =>
  s.classes.flatMap((c) => c.subjects.flatMap((sub) => sub.topics.flatMap((t) => t.subtopics.flatMap((st) =>
    st.sessions.map((se) => ({ session: se, trail: `${c.name} · ${sub.name} · ${t.name} · ${st.name}` }))))));

export default function AcademiaApp() {
  const [cat, setCat] = useState<Catalogue | null>(null);
  const [added, setAddedState] = useState<string[]>([]);
  const [attempts, setAttempts] = useState<LocalAttempt[]>([]);
  const [online, setOnline] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [q, setQ] = useState("");
  // The views the learner opened, in order: Back retraces them to Home.
  const [viewTrail, setViewTrail] = useState<View[]>([{ k: "home" }]);
  const view = viewTrail[viewTrail.length - 1];
  const setView = useCallback((next: View | ((current: View) => View)) => {
    setViewTrail((trail) => pushView(trail, typeof next === "function" ? next(trail[trail.length - 1]) : next, appViewKey));
  }, []);
  const backView = useCallback(() => setViewTrail((trail) => popView(trail, appParentView)), []);
  const [sAttempts, setSAttempts] = useState<SessionAttempt[]>([]);
  const sRef = useRef<SessionAttempt[]>([]);
  const [histTab, setHistTab] = useState<"started" | "completed">("started");
  const [currentSchoolId, setCurrentSchoolId] = useState<string | null>(null);
  const [mmTheme, setMmThemeState] = useState<"dark" | "light">("dark");
  const [mmPalette, setMmPaletteState] = useState<MmPalette>("ocean");
  const [paletteOpen, setPaletteOpen] = useState(false);
  // Tiers (next edition §3/§4/§6). Device-only default tier: Academia never
  // uses the Mathemagine login. A Session opens on the default tier (Beginner unless
  // changed) until the learner switches it with the top-right selector.
  const { tier: defaultTier, setTier: setDefaultTier } = useDefaultTier();
  const [sessionTier, setSessionTier] = useState<{ sessionId: string; tier: AcademiaTier } | null>(null);
  const [evalView, setEvalView] = useState<PerformanceView>(defaultTier);
  useEffect(() => {
    try {
      const t = localStorage.getItem("mathemagine.theme"); if (t === "light" || t === "dark") setMmThemeState(t);
      const p = localStorage.getItem("mathemagine.palette") as MmPalette | null; if (p && MM_PALETTES.some((x) => x.id === p)) setMmPaletteState(p);
    } catch { /* private mode */ }
  }, []);
  const setMmTheme = (t: "dark" | "light") => { setMmThemeState(t); try { localStorage.setItem("mathemagine.theme", t); } catch { /* */ } };
  const setMmPalette = (p: MmPalette) => { setMmPaletteState(p); try { localStorage.setItem("mathemagine.palette", p); } catch { /* */ } };
  const [browseStart, setBrowseStart] = useState<{ school: string; path: number[] } | null>(null);
  const restartRef = useRef(new Set<string>());
  const [installEvt, setInstallEvt] = useState<InstallEvent | null>(null);
  const [device, setDevice] = useState<{ target: InstallTarget; standalone: boolean }>({ target: "desktop", standalone: true });
  const [guideOpen, setGuideOpen] = useState(false);
  const [readiness] = useState<OfflineReadiness | null>(null);
  const [readyAt, setReadyAt] = useState<string | null>(null);
  const [dl, setDl] = useState<{ percent: number; error: string | null } | null>(null);
  // Background version check: idle, updating (banner), or failed (banner with Retry).
  const [sync, setSync] = useState<"idle" | "updating" | "failed">("idle");
  const [shellUpdate, setShellUpdate] = useState<UpdateButtonState>("idle");
  useEffect(() => {
    const target = installTargetFor(navigator.userAgent, navigator.maxTouchPoints, navigator.platform);
    // Running as an installed app counts only when it is Academia's own window:
    // inside the Mathemagine app window, Academia can still be installed.
    const standalone = isInstalledApp() && currentAppWindow() !== "mathemagine";
    setDevice({ target, standalone });
    // Arriving from the front page's Download button opens the guide straight away.
    if (!standalone && target.startsWith("ios") && new URLSearchParams(window.location.search).get("install") === "1") setGuideOpen(true);
  }, []);
  const { target, standalone } = device;
  const isAndroid = target === "android";
  const isIOS = target === "ios-safari" || target === "ios-other-browser";

  useEffect(() => {
    // Tells the boot watchdog (academia-app route head) the app really started.
    (window as unknown as { __academiaReady?: boolean }).__academiaReady = true;
    try { sessionStorage.removeItem("aca-repair"); } catch { /* ignore */ }
    void registerAcademiaSW();
    setOnline(navigator.onLine);
    // New content is picked up by the version check below (open, back online, back to the tab) or the Update button.
    const on = () => { setOnline(true); void syncAttempts(); };
    const off = () => setOnline(false);
    const bip = (e: Event) => { e.preventDefault(); setInstallEvt(e as InstallEvent); };
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    window.addEventListener("beforeinstallprompt", bip);
    (async () => {
      const local = await getCatalogue().catch(() => undefined);
      if (local) setCat(local);
      setAddedState(await getAdded().catch(() => []));
      setAttempts(await allAttempts().catch(() => []));
      const sa = await allSessionAttempts().catch(() => [] as SessionAttempt[]);
      sRef.current = sa; setSAttempts(sa);
      setCurrentSchoolId((await getKv<string>("currentSchool").catch(() => undefined)) ?? null);
      setReadyAt((await getReadyAt().catch(() => undefined)) ?? null);
      setLoaded(true);
      if (navigator.onLine) void syncAttempts();
    })();
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
      window.removeEventListener("beforeinstallprompt", bip);
    };
  }, []);

  const [videos, setVideos] = useState<{ done: number; total: number } | null>(null);
  const runDownload = useCallback(async (ids: string[]) => {
    if (!navigator.onLine) { setDl({ percent: 0, error: "Connect to the internet to update." }); return; }
    setDl({ percent: 5, error: null });
    const r = await getReady(ids, (p) => setDl({ percent: p, error: null }), (d, t) => setVideos(t ? { done: d, total: t } : null));
    if (r.ok) { setCat(r.catalogue); setReadyAt(r.at); setDl(null); setSync("idle"); }
    else setDl({ percent: 0, error: r.reason === "offline" ? "Connect to the internet to update." : "The download did not finish. Your saved copy is unchanged — try again." });
  }, []);

  // Academia is the source of truth: on open, when the connection returns, and when the app
  // comes back to the front, ask the server for the pack version and download again only if it
  // differs from the saved copy (or the saved copy is an older format). Failures stay visible.
  const syncing = useRef(false);
  const addedRef = useRef(added);
  addedRef.current = added;
  const viewKindRef = useRef(view.k);
  viewKindRef.current = view.k;
  const checkForNewContent = useCallback(async () => {
    // Never swap content under a student who is answering; the next open or return checks again.
    if (syncing.current || !navigator.onLine || viewKindRef.current === "activity" || viewKindRef.current === "paper") return;
    syncing.current = true;
    try {
      const outcome = await syncIfStale({
        saved: () => getCatalogue().catch(() => undefined),
        remote: () => fetchRemoteVersion(),
        download: async () => {
          setSync("updating");
          const r = await getReady(addedRef.current, () => undefined, (d, t) => setVideos(t ? { done: d, total: t } : null));
          if (r.ok) { setCat(r.catalogue); setReadyAt(r.at); }
          return r.ok;
        },
      });
      setSync(outcome === "failed" ? "failed" : "idle");
      // Finish anything the first download left out (cut-short videos, late pictures). Files
      // already saved are not touched, so what is on the device does not change by itself.
      if (outcome === "unchanged" || outcome === "updated") {
        const saved = await getCatalogue().catch(() => undefined);
        const mine = (saved?.schools ?? []).filter((school) => addedRef.current.includes(school.id));
        if (mine.length) void resumeMissingMedia(mine).catch(() => undefined);
      }
    } finally {
      syncing.current = false;
    }
  }, []);
  useEffect(() => {
    if (!loaded || !readyAt) return;
    void checkForNewContent();
    const again = () => { if (document.visibilityState !== "hidden") void checkForNewContent(); };
    window.addEventListener("online", again);
    document.addEventListener("visibilitychange", again);
    return () => { window.removeEventListener("online", again); document.removeEventListener("visibilitychange", again); };
    // readyAt only matters as "has a saved copy"; its changes after an update must not re-trigger a check.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, !!readyAt, checkForNewContent]);

  // First open: download everything once, with data, before the app is used.
  useEffect(() => {
    if (loaded && !readyAt && !dl) void runDownload(added);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, readyAt]);

  const toggleAdd = async (id: string) => {
    const adding = !added.includes(id);
    const next = adding ? [...added, id] : added.filter((x) => x !== id);
    setAddedState(next);
    await setAdded(next);
    if (adding && navigator.onLine) void runDownload(next);
  };

  const onFinish = useCallback(async (a: LocalAttempt) => {
    await saveAttempt(a);
    setAttempts(await allAttempts());
    if (navigator.onLine) void syncAttempts();
  }, []);

  const sessions = useMemo(() => sessionIndex(cat), [cat]);
  // Navigation holds pack objects, not just ids. A download can finish while
  // the learner is browsing a school/Session; rebind those snapshots or the
  // next Practice/Play still opens the old board despite a successful update.
  // Never replace a question under active work. Returning to its Session picks
  // up the current pack without deleting attempts, earned marks or selection.
  useEffect(() => {
    setView(current => {
      if (current.k === "school") {
        const school = cat?.schools.find(s => s.id === current.school.id);
        return school && school !== current.school ? { ...current, school } : current;
      }
      if (current.k === "session") {
        const hit = sessions.get(current.session.id);
        return hit && (hit.session !== current.session || hit.school !== current.school)
          ? { ...current, school: hit.school, session: hit.session, trail: hit.trail } : current;
      }
      return current;
    });
  }, [cat, sessions, view.k]);

  const putAttempts = useCallback((next: SessionAttempt[], changed: SessionAttempt[]) => {
    sRef.current = next; setSAttempts(next);
    for (const a of changed) void saveSessionAttempt(a);
  }, []);
  const tierMaps = useCallback((sessionId: string) => {
    const hit = sessions.get(sessionId);
    const activityTiers: Record<string, AcademiaTier> = {};
    for (const a of hit?.session.activities ?? []) activityTiers[a.id] = normalizeTier(a.tier);
    return { hit, activityTiers };
  }, [sessions]);
  /** First mathematical input in Practice or Play: resume this tier, or start one new attempt for it. */
  const onMathInput = useCallback((sessionId: string, tier: AcademiaTier) => {
    const { hit, activityTiers } = tierMaps(sessionId);
    if (!hit) return;
    const activityMax: Record<string, number> = {};
    for (const a of hit.session.activities) {
      if (normalizeTier(a.tier) !== tier) continue;
      const board = a.board ?? a.game?.board ?? null;
      activityMax[a.id] = board ? board.totalMarks : (a.lines ?? []).slice(1).reduce((n, l) => n + l.marks, 0);
    }
    const restart = restartRef.current.has(`${sessionId}:${tier}`) || restartRef.current.has(sessionId);
    restartRef.current.delete(`${sessionId}:${tier}`);
    restartRef.current.delete(sessionId);
    const r = ensureAttempt(sRef.current, { ...hit.ctx, tier, activityMax }, { now: new Date().toISOString(), id: crypto.randomUUID(), restart, activityTiers });
    const prev = sRef.current.find((a) => a.id === r.attempt.id);
    if (r.created) putAttempts(r.attempts, r.attempts.filter((a) => a.id === r.attempt.id || a.sessionId === sessionId));
    else if (!prev || prev.tier !== r.attempt.tier) putAttempts(r.attempts, [r.attempt]);
  }, [putAttempts, tierMaps]);
  const onMarks = useCallback((sessionId: string, activityId: string, mode: "practice" | "play", lineId: string, marks: number, tier: AcademiaTier) => {
    onMathInput(sessionId, tier);
    const { activityTiers } = tierMaps(sessionId);
    const cur = currentAttempt(sRef.current, sessionId, tier, activityTiers);
    if (!cur) return;
    const next = recordMarks(cur, { eventId: `${activityId}:${mode}:${lineId}`, activityId, mode, marks, now: new Date().toISOString() });
    if (next !== cur) putAttempts(sRef.current.map((a) => (a.id === cur.id ? next : a)), [next]);
  }, [onMathInput, putAttempts, tierMaps]);
  const updateOne = (a: SessionAttempt) => putAttempts(sRef.current.map((x) => (x.id === a.id ? a : x)), [a]);
  const openSessionId = (id: string) => { const h = sessions.get(id); if (h) setView({ k: "session", school: h.school, session: h.session, trail: h.trail }); };
  const restartSession = (a: SessionAttempt) => {
    if (isTier(a.tier)) {
      restartRef.current.add(`${a.sessionId}:${a.tier}`);
      setSessionTier({ sessionId: a.sessionId, tier: a.tier });
    } else restartRef.current.add(a.sessionId);
    openSessionId(a.sessionId);
  };
  const chooseSchool = (id: string) => { setCurrentSchoolId(id); void setKv("currentSchool", id); };

  const schools = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (cat?.schools ?? []).filter((s) => !t || `${s.name} ${s.schoolName}`.toLowerCase().includes(t));
  }, [cat, q]);
  const summaries = useMemo(() => summariseAttempts(attempts), [attempts]);
  const lookup = useMemo(() => {
    const m = new Map<string, { school: PackSchool; session: PackSession; trail: string; activity: PackActivity }>();
    for (const school of cat?.schools ?? []) for (const { session, trail } of sessionsOf(school))
      for (const activity of session.activities) m.set(activity.id, { school, session, trail, activity });
    return m;
  }, [cat]);
  const mine = useMemo(() => (cat?.schools ?? []).filter((s) => added.includes(s.id)), [cat, added]);
  const currentSchool = useMemo(() => (cat?.schools ?? []).find((s) => s.id === currentSchoolId) ?? mine[0] ?? null, [cat, currentSchoolId, mine]);
  // Only one school is active: Home, History and Evaluation show its records.
  // Other schools' records stay saved and come back on switching.
  const schoolAttempts = useMemo(() => (currentSchool ? sAttempts.filter((a) => sessions.get(a.sessionId)?.school.id === currentSchool.id) : sAttempts), [sAttempts, sessions, currentSchool]);
  const activityTiers = useMemo(() => {
    const map: Record<string, AcademiaTier> = {};
    for (const school of cat?.schools ?? []) for (const { session } of sessionsOf(school))
      for (const a of session.activities) map[a.id] = normalizeTier(a.tier);
    return map;
  }, [cat]);
  // Older saves have no tier. When every activity is one tier, remember that tier
  // on the attempt so a reload does not mix it into another level.
  useEffect(() => {
    if (!loaded) return;
    const changed: SessionAttempt[] = [];
    const next = sRef.current.map((a) => {
      if (isTier(a.tier)) return a;
      const tier = classifyAttemptTier({ ...a, tier: null }, activityTiers);
      if (!tier) return a;
      const stamped = { ...a, tier };
      changed.push(stamped);
      return stamped;
    });
    if (changed.length) putAttempts(next, changed);
  }, [loaded, activityTiers, putAttempts]);
  const recent = useMemo(() => {
    const seen = new Map<string, { sessionId: string; title: string; trail: string; status: string; at: string }>();
    for (const a of [...schoolAttempts].filter((x) => x.status !== "removed").sort((x, y) => y.lastAt.localeCompare(x.lastAt)))
      if (!seen.has(a.sessionId)) seen.set(a.sessionId, { sessionId: a.sessionId, title: a.sessionTitle, trail: a.trail, status: a.status === "completed" ? "Completed" : "In progress", at: a.lastAt });
    return [...seen.values()].slice(0, 5);
  }, [schoolAttempts]);
  // A Game or Adventure takes the whole screen: no tab bar, no header, no padding, until the student leaves it.
  const immersive = isImmersiveView(view);
  const tab = view.k === "history" || view.k === "review" ? "history" : view.k === "evaluation" ? "evaluation" : view.k === "account" || view.k === "schools" || view.k === "catalog" ? "account" : view.k === "home" ? "home" : "learn";
  const goTab = (t: string) => {
    if (t === "learn") setView(currentSchool ? { k: "school", school: currentSchool } : { k: "schools" });
    else setView({ k: t as "home" });
  };
  const inPastQuestions = isPastQuestionsViewKind(view.k) || (view.k === "paper" && !!view.fromPq);
  const headerTitle = academiaAppHeaderTitle(view.k, view.k === "paper" && !!view.fromPq);
  const rememberPq = (resume: PastQuestionsResume) => { void savePastQuestionsResume(resume); };
  const changeClassSubject = (school: PackSchool) => setView({ k: "past-questions", school });
  const openPastQuestions = () => {
    if (!currentSchool) { setView({ k: "schools" }); return; }
    if (inPastQuestions) { setView({ k: "school", school: currentSchool }); return; }
    const school = currentSchool;
    void loadPastQuestionsResume(school.id).then((resume) => {
      setView(pastQuestionsView(school, resolvePastQuestionsResume(school, resume)));
    });
  };
  const leavePastQuestions = () => {
    if (currentSchool) setView({ k: "school", school: currentSchool });
    else goTab("learn");
  };
  const tierSessionId = view.k === "session" || view.k === "activity" ? view.session.id : null;
  const activeTier: AcademiaTier = tierSessionId && sessionTier?.sessionId === tierSessionId ? sessionTier.tier : defaultTier;
  const onTierChange = (next: AcademiaTier) => {
    if (view.k === "session") setSessionTier({ sessionId: view.session.id, tier: next });
    else if (view.k === "activity") {
      // Switching tier from inside an activity goes back to the Session in that tier.
      setSessionTier({ sessionId: view.session.id, tier: next });
      setView({ k: "session", school: view.school, session: view.session, trail: view.trail });
    } else setDefaultTier(next);
  };
  const activityTitles = useMemo(() => Object.fromEntries([...lookup.entries()].map(([id, h]) => [id, h.activity.title])), [lookup]);


  const downloading = dl && !dl.error;
  const themeCls = (view.k === "activity" || view.k === "paper") ? "" : `mm-app ${mmTheme === "light" ? "mm-light" : "mm-dark"} mm-palette-${mmPalette}`;
  if (loaded && (downloading || (!readyAt && dl))) {
    return (
      <main className="relative min-h-[100dvh] bg-background">
        <GameLoadingScreen progress={dl?.percent ?? 5} restoring={Boolean(readyAt)} />
        {dl?.error && (
          <div className="absolute inset-x-0 bottom-10 z-50 flex flex-col items-center gap-3 px-6 text-center">
            <p className="text-sm text-foreground">{readyAt ? dl.error : "Academia needs the internet once to download everything. Turn on data, then try again."}</p>
            <div className="flex gap-2">
              <button type="button" onClick={() => void runDownload(added)} className="rounded-full bg-primary px-5 py-2 font-semibold text-primary-foreground">Try again</button>
              {readyAt && <button type="button" onClick={() => setDl(null)} className="rounded-full border border-border px-5 py-2">Keep my saved copy</button>}
            </div>
          </div>
        )}
      </main>
    );
  }

  return (
    <main className={`min-h-[100dvh] bg-background text-foreground ${themeCls}`}>
      {guideOpen && <IosInstallGuide inSafari={target === "ios-safari"} onClose={() => setGuideOpen(false)} />}
      {!immersive && <header className="sticky top-0 z-20 flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-card/90 px-4 py-3 backdrop-blur xl:pr-16">
        {view.k !== "home" && (
          <button
            type="button"
            aria-label="Back"
            data-nav-back
            onClick={backView}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-border hover:border-primary"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
        )}
        <img src="/academia-icon-192.png" alt="" width={32} height={32} className="h-8 w-8 rounded-lg" />
        {inPastQuestions ? (
          <button type="button" data-testid="academia-app-title" onClick={leavePastQuestions} className="mm-title text-lg font-extrabold tracking-tight">
            {headerTitle}
          </button>
        ) : (
          <span data-testid="academia-app-title" className="mm-title text-lg font-extrabold tracking-tight">{headerTitle}</span>
        )}
        <span className="ml-auto inline-flex items-center gap-1 text-xs text-muted-foreground">
          {online ? <Wifi className="h-4 w-4" /> : <WifiOff className="h-4 w-4" />}
          {online ? "Online" : "Offline"}
        </span>
        <button type="button" onClick={() => setPaletteOpen((o) => !o)} aria-label="Colour theme" aria-expanded={paletteOpen}
          className="grid h-9 w-9 place-items-center rounded-full border border-border"><Palette className="h-4 w-4" /></button>
        <button type="button" onClick={() => setMmTheme(mmTheme === "dark" ? "light" : "dark")}
          aria-label={mmTheme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
          className="mm-theme-btn grid h-9 w-9 place-items-center rounded-full">
          {mmTheme === "dark" ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
        </button>
        {paletteOpen && (
          <div role="menu" aria-label="Colour theme" className="mm-card absolute right-4 top-14 z-40 w-52 p-2">
            {MM_PALETTES.map((p) => (
              <button key={p.id} type="button" role="menuitemradio" aria-checked={mmPalette === p.id} onClick={() => { setMmPalette(p.id); setPaletteOpen(false); }}
                className={`flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm ${mmPalette === p.id ? "bg-primary/15 font-bold" : ""}`}>
                <span aria-hidden className="h-4 w-8 rounded-full" style={{ background: p.swatch }} /> {p.label}
              </button>
            ))}
          </div>
        )}
        {installEvt && (
          <button type="button" onClick={() => installEvt.prompt().then(() => setInstallEvt(null))}
            className="inline-flex items-center gap-1 rounded-full bg-primary px-3 py-1.5 text-sm font-semibold text-primary-foreground">
            <Download className="h-4 w-4" /> Install
          </button>
        )}
        {/* Tier selector, top right (§3). Phone: its own right-aligned row under
            the header so it keeps full thumb size. Home/Learn set the default
            tier; a Session switches video and questions together. */}
        {/* In a Session the selector sits directly above the video instead (see below). */}
        {view.k === "evaluation" ? (
          <div className="order-last flex w-full justify-end sm:order-none sm:w-auto">
            <PerformanceTabs value={evalView} onChange={setEvalView} />
          </div>
        ) : view.k !== "session" && (
          <div className={`order-last flex w-full items-center gap-2 sm:order-none sm:w-auto ${tab === "learn" ? "justify-between sm:justify-end" : "justify-end"}`}>
            {tab === "learn" && (
              <button
                type="button"
                data-testid="learn-past-questions"
                aria-pressed={inPastQuestions}
                onClick={openPastQuestions}
                className={`inline-flex min-h-12 items-center rounded-full border px-4 text-sm font-bold ${inPastQuestions ? "border-primary bg-primary/10 text-primary" : "border-border bg-background"}`}
              >
                Past Questions
              </button>
            )}
            <TierSwitcher value={activeTier} onChange={onTierChange} label={tierSessionId ? "Session tier" : "Default tier"} />
          </div>
        )}
      </header>}

      {sync !== "idle" && (
        <div role="status" aria-live="polite" className={`flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border px-4 py-2 text-sm md:pl-56 ${sync === "failed" ? "bg-destructive/10 text-foreground" : "bg-primary/10 text-foreground"}`}>
          {sync === "updating" ? (
            <>
              <RefreshCw className="h-4 w-4 shrink-0 animate-spin" aria-hidden />
              <span className="min-w-0 flex-1 break-words">New content available, updating…</span>
            </>
          ) : (
            <>
              <span className="min-w-0 flex-1 break-words">{updateFailedMessage(readyAt)}</span>
              <button type="button" onClick={() => void checkForNewContent()} className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-full bg-primary px-4 font-semibold text-primary-foreground">
                <RefreshCw className="h-4 w-4" aria-hidden /> Retry
              </button>
            </>
          )}
        </div>
      )}

      {!immersive && <nav data-testid="academia-app-nav" aria-label="Academia" className="fixed inset-x-0 bottom-0 z-30 flex border-t border-border bg-card/95 backdrop-blur md:inset-y-0 md:left-0 md:right-auto md:top-[57px] md:w-52 md:flex-col md:gap-1 md:border-r md:border-t-0 md:p-3">
        {ACADEMIA_APP_NAV.map(({ k, label }) => {
          const Icon = { home: Home, learn: BookOpen, history: History, evaluation: BarChart3, account: School }[k];
          return (
          <button key={k} type="button" onClick={() => goTab(k)} aria-current={tab === k ? "page" : undefined}
            className={`flex min-h-[56px] flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold md:min-h-[44px] md:flex-none md:flex-row md:justify-start md:gap-3 md:rounded-xl md:px-3 md:text-sm ${tab === k ? "text-primary md:bg-primary/10" : "text-muted-foreground"}`}>
            <Icon className="h-5 w-5" /> {label}
          </button>
          );
        })}
      </nav>}
      <div className={immersive ? "" : `mx-auto ${view.k === "session" ? "max-w-7xl" : "max-w-4xl"} px-4 pb-24 pt-5 md:pb-8 md:pl-56`}>
        {view.k === "home" && !standalone && (
          <section aria-label="Install Academia" className="mb-5 rounded-2xl border border-primary/40 bg-card p-4">
            <p className="font-semibold">Install Academia on this device</p>
            <p className="mt-1 text-sm text-muted-foreground">Opens from its own icon and works with no data. No account needed.</p>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              {isAndroid && (
                <a href="/mathgpl-academia.apk" download className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-full bg-primary px-5 font-semibold text-primary-foreground">
                  <Download className="h-5 w-5" /> Download Android app
                </a>
              )}
              {isIOS && (
                <button type="button" onClick={() => setGuideOpen(true)}
                  className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-full bg-primary px-5 font-semibold text-primary-foreground">
                  <Download className="h-5 w-5" /> Install Academia
                </button>
              )}
              {installEvt && (
                <button type="button" onClick={() => installEvt.prompt().then(() => setInstallEvt(null))}
                  className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-full border border-primary px-5 font-semibold text-primary">
                  <Download className="h-5 w-5" /> Install now
                </button>
              )}
            </div>
            {isAndroid && <p className="mt-2 text-xs text-muted-foreground">Open the downloaded file and tap Install. If your phone asks, allow installs from your browser.</p>}
            {isIOS && <p className="mt-2 text-xs text-muted-foreground">Takes three taps in Safari. The button shows you exactly where.</p>}
            {!isAndroid && !isIOS && !installEvt && <p className="mt-2 text-sm text-muted-foreground">In Chrome or Edge, click the Install icon at the right of the address bar.</p>}
          </section>
        )}
        {view.k === "home" && loaded && (
          <div className="mb-5">
            <HomeScreen onSubjectQuestions={(subject) => setView({ k: "papers", subject })} school={currentSchool} attempts={schoolAttempts} recent={recent}
              onContinue={(a) => openSessionId(a.sessionId)} onOpenSession={openSessionId}
              onTab={(t, sub) => { if (sub) setHistTab(sub); goTab(t); }}
              onSubject={(ci, si) => { if (currentSchool) { setBrowseStart({ school: currentSchool.id, path: [ci, si, 0, 0] }); setView({ k: "school", school: currentSchool }); } }} />
          </div>
        )}
        {view.k === "catalog" && (
          <Suspense fallback={<p className="text-sm text-muted-foreground">Opening catalog…</p>}>
            <AcademiaAppCatalog />
          </Suspense>
        )}
        {view.k === "history" && (
          <HistoryScreen attempts={schoolAttempts} tab={histTab} setTab={setHistTab}
            onContinue={(a) => openSessionId(a.sessionId)} onRestart={restartSession}
            onRemove={(a) => updateOne(removeAttempt(a, new Date().toISOString()))} onRecover={(a) => updateOne(recoverAttempt(a))}
            onReview={(a) => setView({ k: "review", attempt: a })} />
        )}
        {view.k === "review" && <ReviewScreen attempt={view.attempt} titles={activityTitles} />}
        {view.k === "evaluation" && <EvaluationScreen attempts={schoolAttempts} view={evalView} activityTiers={activityTiers} />}
        {view.k === "results" && (
          <section aria-label="My results">
            <h1 className="mb-3 text-2xl font-bold">My results</h1>
            {!attempts.length && <p className="text-sm text-muted-foreground">No attempts yet.</p>}
            <ul className="space-y-2">
              {[...attempts].sort((x, y) => y.at.localeCompare(x.at)).map((at) => {
                const hit = lookup.get(at.activityId);
                return (
                  <li key={at.id} className="rounded-xl border border-border bg-card p-3">
                    <div className="flex items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs text-muted-foreground">{hit ? `${hit.school.name} · ${hit.session.title}` : "Activity"}</p>
                        <p className="truncate font-semibold">{hit?.activity.title ?? "Activity"} <span className="text-xs font-normal capitalize text-muted-foreground">· {at.mode}</span></p>
                      </div>
                      <span className="text-lg font-bold">{at.score}/{at.maxScore}</span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {new Date(at.at).toLocaleString()}
                      {at.lines ? ` · ${at.lines.filter((l) => l.correct).length}/${at.lines.length} lines right` : ""}
                      {at.seconds != null ? ` · ${at.seconds}s` : ""}
                      {at.synced ? " · sent to school" : " · saved on this device"}
                    </p>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
        {view.k === "home" && (
          <section aria-label="Update" className="mb-5 rounded-2xl border border-border bg-card p-3">
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{readyAt ? "Saved on this phone — works with no data" : "Not downloaded yet"}</p>
                {readyAt && <p className="text-xs text-muted-foreground">Lessons last updated {new Date(readyAt).toLocaleString()}</p>}
                {videos && videos.done < videos.total && <p className="text-xs text-muted-foreground">Videos: {videos.done} of {videos.total} saved</p>}
                {dl?.error && <p className="text-xs text-destructive">{dl.error}</p>}
              </div>
              <button type="button" data-testid="update-lessons-and-app" data-state={shellUpdate} disabled={shellUpdate === "checking" || shellUpdate === "updating"}
                onClick={() => {
                  void (async () => {
                    setShellUpdate("checking");
                    await runDownload(added);
                    const final = await runUpdateApp(setShellUpdate, { mode: "manual" });
                    if (final !== "updating") setTimeout(() => setShellUpdate("idle"), 4000);
                  })();
                }}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-primary px-4 font-semibold text-primary-foreground disabled:opacity-80">
                <RefreshCw className={`h-4 w-4 ${shellUpdate === "checking" || shellUpdate === "updating" ? "motion-safe:animate-spin" : ""}`} /> {shellUpdate === "idle" ? "Update" : updateButtonLabel(shellUpdate)}
              </button>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">Update refreshes saved lessons and reloads this app from the live website so it matches what mathgpl.com is showing. Your saved schools and login stay.</p>
          </section>
        )}
        {view.k === "home" && (
          <section className="mb-5 rounded-2xl border border-primary/40 bg-card p-4">
            <p className="font-semibold">Build Academia</p>
            <p className="mt-1 text-sm text-muted-foreground">School and teacher accounts manage the catalog here — the same ⋯ menu as the website.</p>
            <button type="button" onClick={() => setView({ k: "catalog" })}
              className="mt-3 inline-flex min-h-[44px] items-center gap-2 rounded-full border border-primary px-4 font-semibold text-primary">
              <Pencil className="h-4 w-4" /> Open catalog
            </button>
          </section>
        )}
        {view.k === "home" && readiness && <OfflineStatus readiness={readiness} hasSchools={mine.length > 0} />}
        {view.k === "account" && (
          <section aria-label="Settings" className="mb-5 rounded-2xl border border-border bg-card p-4">
            <h2 className="mb-3 text-lg font-bold">Settings</h2>
            {/* §9: default tier + Floating Number Size live in the app's own settings, with a live preview. */}
            <LearningPreferences />
            {/* Brings the installed Academia app onto the latest published version (offline lessons are kept). */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
              <div className="min-w-0">
                <p className="font-semibold">Build Academia</p>
                <p className="text-sm text-muted-foreground">The school and teacher catalog uses the same ⋯ menu as the website.</p>
              </div>
              <button type="button" onClick={() => setView({ k: "catalog" })}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-primary px-4 font-semibold text-primary">
                <Pencil className="h-4 w-4" /> Open catalog
              </button>
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
              <div className="min-w-0">
                <p className="font-semibold">App version</p>
                <p className="text-sm text-muted-foreground">Checks the live website and reloads this app onto it. Your saved schools, lessons and sign-in stay.</p>
              </div>
              <UpdateAppButton className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-primary px-4 font-semibold text-primary-foreground disabled:opacity-80" />
            </div>
          </section>
        )}
        {<div hidden={view.k !== "account"}><MyAccount sessions={[...sessions.values()].map(s=>({id:s.session.id,title:s.session.title,trail:s.trail}))} onSchools={()=>setView({k:"schools"})} onChanged={()=>{void allAttempts().then(setAttempts);void allSessionAttempts().then(a=>{sRef.current=a;setSAttempts(a);});}} /></div>}
        {view.k === "schools" && (
          <>
            <h1 className="mb-3 text-2xl font-bold">Schools</h1>
            {currentSchool && (
              <section className="mb-5 rounded-2xl border border-primary/40 bg-card p-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Current school</p>
                <p className="text-lg font-bold">{currentSchool.name}</p>
                <p className="text-sm text-muted-foreground">{currentSchool.schoolName}</p>
              </section>
            )}
            {!loaded ? <p className="text-muted-foreground">Opening…</p> : !cat ? (
              <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
                Connect to the internet once to download the public schools. After that, everything works offline.
              </p>
            ) : (
              <>
                {mine.length > 0 && (
                  <section className="mb-6">
                    <h2 className="mb-2 text-sm font-semibold uppercase tracking-wider text-muted-foreground">My saved schools</h2>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {mine.map((s) => <SchoolCard key={s.id} s={s} added current={currentSchool?.id === s.id} hasCurrent={!!currentSchool} onOpen={() => { chooseSchool(s.id); setView({ k: "school", school: s }); }} onChoose={() => chooseSchool(s.id)} onRemove={() => toggleAdd(s.id)} />)}
                    </div>
                  </section>
                )}
                <h2 className="mb-2 text-sm font-semibold uppercase tracking-wider text-muted-foreground">Explore public schools</h2>
                <label className="mb-3 flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-2">
                  <Search className="h-4 w-4 text-muted-foreground" />
                  <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search schools" className="w-full bg-transparent outline-none" />
                </label>
                <div className="grid gap-3 sm:grid-cols-2">
                  {schools.map((s) => <SchoolCard key={s.id} s={s} added={added.includes(s.id)} current={currentSchool?.id === s.id} hasCurrent={!!currentSchool} onOpen={() => { chooseSchool(s.id); if (!added.includes(s.id)) void toggleAdd(s.id); setView({ k: "school", school: s }); }} onChoose={() => { chooseSchool(s.id); if (!added.includes(s.id)) void toggleAdd(s.id); }} />)}
                  {!schools.length && <p className="text-sm text-muted-foreground">No schools match.</p>}
                </div>
              </>
            )}
          </>
        )}

        {view.k === "past-questions" && (
          <LearnPastQuestionClasses
            classes={view.school.classes}
            onOpen={(cls) => {
              rememberPq({ schoolId: view.school.id, classId: cls.id });
              setView({ k: "past-questions-subjects", school: view.school, classId: cls.id });
            }}
          />
        )}
        {view.k === "past-questions-subjects" && (() => {
          const cls = findPastQuestionClass(view.school, view.classId);
          return (
            <LearnPastQuestionSubjects
              classTitle={cls?.name ?? "Class"}
              subjects={cls?.subjects ?? []}
              onChange={() => changeClassSubject(view.school)}
              onOpen={(subject) => {
                rememberPq({ schoolId: view.school.id, classId: view.classId, subjectId: subject.id });
                setView({ k: "past-questions-papers", school: view.school, classId: view.classId, subjectId: subject.id });
              }}
            />
          );
        })()}
        {view.k === "past-questions-papers" && (() => {
          const cls = findPastQuestionClass(view.school, view.classId);
          const subject = cls ? findPastQuestionSubject(cls, view.subjectId) : null;
          return (
            <LearnPastQuestionPapers
              classTitle={cls?.name ?? "Class"}
              subjectName={subject?.name ?? "Subject"}
              papers={subject?.papers ?? []}
              onChange={() => changeClassSubject(view.school)}
              onOpen={(paper) => {
                rememberPq({ schoolId: view.school.id, classId: view.classId, subjectId: view.subjectId, paperId: paper.id, questionN: paper.questions[0]?.n ?? null });
                setView({ k: "paper", subject: subject ?? { id: view.subjectId, name: "Subject", topics: [], papers: [] }, paper, fromPq: { school: view.school, classId: view.classId, subjectId: view.subjectId }, startN: paper.questions[0]?.n });
              }}
            />
          );
        })()}
        {view.k === "papers" && <section>
          <h1 className="mb-4 text-2xl font-bold">{view.subject.name} · Questions</h1>
          <div className="space-y-3">{(view.subject.papers ?? []).map((paper) => <button key={paper.id} className="block w-full rounded-xl border p-4 text-left" onClick={() => setView({ k: "paper", subject: view.subject, paper })}>
            <strong>{paper.title}</strong><span className="ml-3">{paper.questions.length} questions</span>
          </button>)}</div>
          {!view.subject.papers?.length && <p>No papers in this subject yet. Use Update when new papers are added.</p>}
        </section>}
        {view.k === "paper" && (
          <>
            {view.fromPq && (
              <div className="mb-3 flex justify-end">
                <ChangeClassSubject onClick={() => view.fromPq && changeClassSubject(view.fromPq.school)} />
              </div>
            )}
            <OfflineMcq
              key={`${view.paper.id}:${view.startN ?? ""}`}
              paper={view.paper}
              startN={view.startN}
              onQuestion={view.fromPq ? (n) => rememberPq({ schoolId: view.fromPq!.school.id, classId: view.fromPq!.classId, subjectId: view.fromPq!.subjectId, paperId: view.paper.id, questionN: n }) : undefined}
              onBack={() => setView(view.fromPq
                ? { k: "past-questions-papers", school: view.fromPq.school, classId: view.fromPq.classId, subjectId: view.fromPq.subjectId }
                : { k: "papers", subject: view.subject })}
            />
          </>
        )}
        {view.k === "school" && (
          <SchoolBrowser onQuestions={(subject) => setView({ k: "papers", subject })} key={view.school.id + (browseStart?.path.join() ?? "")} school={view.school} attempts={attempts} start={browseStart?.school === view.school.id ? browseStart.path : undefined}
            onOpen={(session, trail) => setView({ k: "session", school: view.school, session, trail })} />
        )}

        {view.k === "session" && (
          <>
            <p className="text-xs text-muted-foreground">{view.trail}</p>
            <h1 className="mb-3 text-2xl font-bold">{view.session.title}</h1>
            {(() => {
              const cur = currentAttempt(sAttempts, view.session.id);
              const pending = restartRef.current.has(view.session.id);
              const done = sAttempts.filter((x) => x.sessionId === view.session.id && x.status === "completed").length;
              return (
                <p className="mb-3 rounded-xl border border-border bg-card px-3 py-2 text-sm text-muted-foreground">
                  {pending ? "Restart ready: a new attempt starts when you write your first step." : cur ? `Attempt ${cur.attemptNo} in progress · ${Object.keys(cur.modeEarned).length ? "marks are being saved on this device" : "no marks yet"}` : "Watching or reading does not start an attempt. It starts when you write your first step in Practice or Play."}
                  {done ? ` · Completed ${done} time${done === 1 ? "" : "s"}` : ""}
                </p>
              );
            })()}
            {/* Tier selector directly above the video: opens on Beginner (or the
                learner's default tier) and steps one tier at a time ◀ ▶. The video
                and the activity list below always follow the selected tier. */}
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2" data-testid="session-tier-bar">
              <p className="text-sm font-semibold">
                Level: <span className={`ml-1 rounded-full border px-2 py-0.5 text-xs ${TIER_TONE[activeTier]}`}>{TIER_LABEL[activeTier]}</span>
                <span className="ml-2 text-xs font-normal text-muted-foreground">{TIERS.indexOf(activeTier) + 1} of {TIERS.length}</span>
              </p>
              <TierSwitcher value={activeTier} onChange={onTierChange} label="Session tier" />
            </div>
            {/* Tier video (§1): never autoplays. Academia shows ONE tier at a time on
                every screen size (phone and laptop): only the selected tier's video renders,
                and the activity list below is that tier's batch. Switch with the Level bar. */}
            <div className="mb-4 mx-auto w-full max-w-3xl" aria-label="Session video" data-testid="session-video-single">
              <SessionTierVideo key={activeTier} tier={activeTier} active online={online}
                url={sessionTierVideoUrl(view.session, activeTier)} />
            </div>
            {view.session.description && <p className="mb-3 text-sm text-muted-foreground">{view.session.description}</p>}
            <div>
              <div className="space-y-3">
                {tierBatch(view.session.activities, activeTier).map((a, i) => {
                  const sum = summaries.get(a.id);
                  const offlineBoard = a.board ?? a.game?.board ?? null;
                  const max = offlineBoard ? offlineBoard.totalMarks : a.lines.slice(1).reduce((n, l) => n + l.marks, 0);
                  const ready = isActivityReady(a);
                  return (
                    <div key={a.id} className="rounded-xl border border-border bg-card p-4">
                      {a.imageUrl && <img src={offlineMediaUrl(a.imageUrl)} alt="" loading="lazy" className="mb-3 max-h-40 w-full rounded-lg object-contain" />}
                      <p className="text-xs text-muted-foreground"><span className={`mr-2 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${TIER_TONE[activeTier]}`}>{TIER_LABEL[activeTier]}</span>Activity {i + 1}{sum ? ` · best ${sum.best}/${max} · last ${sum.latest}/${max}` : ""}</p>
                      <p className="font-semibold">{a.title}</p>
                      {ready ? <p className="mb-3 font-mono text-lg">{a.mcq ? `${a.mcq.questions.length} multiple-choice questions` : a.adventure ? `${a.adventure.questions.length} Adventure questions` : offlineBoard?.questionText ?? a.lines[0]?.equation}</p> : <p className="mb-1 text-sm text-muted-foreground">{activityNotReadyReason(a, cat?.schema) ?? "No question yet"}</p>}
                      {ready && (
                        <div className="flex gap-2">
                          {(a.game && inActivityChain(a, "play") ? (["practice", "play"] as const) : (["practice"] as const)).map((mode) => (
                            <button key={mode} type="button"
                              onClick={() => setView({ k: "activity", school: view.school, session: view.session, trail: view.trail, activity: a, mode })}
                              className={`${PRACTICE_THUMB_BUTTON} flex-1 rounded-full bg-primary capitalize text-primary-foreground sm:flex-none sm:px-6`}>
                              {a.mcq ? "Answer questions" : a.adventure ? "Start Adventure" : mode}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
                {!tierBatch(view.session.activities, activeTier).length && (
                  <p className="rounded-xl border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground" data-testid="tier-activities-empty">
                    No {TIER_LABEL[activeTier].toLowerCase()} activities in this session yet.
                  </p>
                )}
                {(() => {
                  const hit = sessions.get(view.session.id);
                  const list = hit ? hit.school.classes[hit.path[0]]?.subjects[hit.path[1]]?.topics[hit.path[2]]?.subtopics[hit.path[3]]?.sessions ?? [] : [];
                  const i = list.findIndex((x) => x.id === view.session.id);
                  const prev = list[i - 1], next = list[i + 1];
                  return (prev || next) ? (
                    <div className="flex gap-2 pt-2">
                      {prev && <button type="button" onClick={() => openSessionId(prev.id)} className="min-h-12 flex-1 truncate rounded-full border border-border px-4 py-2 text-sm">← {prev.title}</button>}
                      {next && <button type="button" onClick={() => openSessionId(next.id)} className="min-h-12 flex-1 truncate rounded-full border border-border px-4 py-2 text-sm">{next.title} →</button>}
                    </div>
                  ) : null;
                })()}
              </div>
            </div>
          </>
        )}

        {view.k === "activity" && (
          <>
            {!immersive && <p className="text-xs text-muted-foreground">{view.session.title}</p>}
            {!immersive && <h1 className="mb-3 text-xl font-bold">{view.activity.title}</h1>}
            <OfflineActivity key={`${view.activity.id}-${view.mode}`} activity={view.activity} sessionId={view.session.id} mode={view.mode} onFinish={onFinish}
              onMathInput={() => onMathInput(view.session.id, normalizeTier(view.activity.tier))}
              onMarks={(e) => onMarks(view.session.id, view.activity.id, view.mode, e.lineId, e.marks, normalizeTier(view.activity.tier))}
              onBack={() => setView({ k: "session", school: view.school, session: view.session, trail: view.trail })}
              playPosition={view.mode === "play" ? sessionPlaySequence(tierBatch(view.session.activities, activeTier), view.activity.id, activity => !!activity.game) : undefined}
              onContinue={(() => {
                if (!inActivityChain(view.activity, view.mode)) return undefined;
                if (view.mode === "play") {
                  const { next } = sessionPlaySequence(tierBatch(view.session.activities, activeTier), view.activity.id, activity => !!activity.game);
                  return next ? () => setView({ ...view, activity: next, mode: "play" }) : undefined;
                }
                // Continue stays inside the selected tier's batch.
                const practice = tierBatch(view.session.activities, activeTier).filter(activity => inActivityChain(activity, "practice") && isActivityReady(activity));
                const index = practice.findIndex(activity => activity.id === view.activity.id);
                const next = index >= 0 ? practice[index + 1] : undefined;
                return next ? () => setView({ ...view, activity: next }) : undefined;
              })()} />
          </>
        )}
      </div>
    </main>
  );
}

function OfflineStatus({ readiness, hasSchools }: { readiness: OfflineReadiness | null; hasSchools: boolean }) {
  if (!readiness) return null;
  if (readiness.state === "unsupported") {
    return <p className="mb-4 rounded-xl border border-border bg-card px-4 py-3 text-xs text-muted-foreground">Offline saving starts once Academia is opened from mathgpl.com.</p>;
  }
  if (readiness.state === "working") {
    if (readiness.total === 0) return null;
    const pct = Math.round((readiness.done / readiness.total) * 100);
    return (
      <div className="mb-4 rounded-xl border border-border bg-card px-4 py-3" aria-live="polite">
        <p className="text-sm font-semibold">Saving for offline… {readiness.done}/{readiness.total} videos</p>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary transition-all" style={{ width: `${pct}%` }} /></div>
      </div>
    );
  }
  return (
    <div className="mb-4 flex items-start gap-2 rounded-xl border border-primary/40 bg-card px-4 py-3" aria-live="polite">
      <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
      <div className="text-sm">
        <p className="font-semibold">Ready offline</p>
        <p className="text-xs text-muted-foreground">
          {hasSchools ? "Your schools and activities work with no data." : "Choose a school on the Schools page to keep it on this device."}
          {readiness.skipped > 0 ? ` ${readiness.skipped} very large video${readiness.skipped === 1 ? "" : "s"} still need data.` : ""}
          {" "}To test, switch on airplane mode and open Academia.
        </p>
      </div>
    </div>
  );
}

function SchoolCard({ s, added, current, hasCurrent, onOpen, onChoose, onRemove }: { s: PackSchool; added: boolean; current: boolean; hasCurrent: boolean; onOpen: () => void; onChoose: () => void; onRemove?: () => void }) {
  return (
    <div className={`mm-card flex items-center gap-3 p-4 ${current ? "ring-2 ring-primary" : ""}`}>
      <span aria-hidden className="mm-school-badge grid h-11 w-11 shrink-0 place-items-center rounded-xl"><School className="h-5 w-5" /></span>
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left">
        <p className="truncate font-semibold">{s.name}</p>
        <p className="truncate text-xs text-muted-foreground">{s.schoolName}{added && !current ? " · saved on this device" : ""}</p>
      </button>
      {current ? (
        <span className="inline-flex h-9 items-center gap-1 rounded-full bg-primary px-3 text-xs font-semibold text-primary-foreground"><Check className="h-4 w-4" /> Current school</span>
      ) : (
        <button type="button" onClick={onChoose} className="mm-accent-btn inline-flex h-9 items-center rounded-full px-4 text-xs font-bold">{hasCurrent ? "Switch" : "Choose"}</button>
      )}
      {onRemove && !current && (
        <button type="button" onClick={() => { if (window.confirm(`Remove ${s.name} from this device? Your saved results stay.`)) onRemove(); }} aria-label={`Remove ${s.name} from this device`} className="grid h-9 w-9 place-items-center rounded-full text-muted-foreground hover:text-destructive"><X className="h-4 w-4" /></button>
      )}
    </div>
  );
}

/** One tier's session video slot. Never autoplays; saved videos play from the device. */
function SessionTierVideo({ tier, url, active, online }: { tier: AcademiaTier; url: string | null; active: boolean; online: boolean }) {
  const yt = url ? youtubeEmbed(url) : null;
  return (
    <figure aria-label={`${TIER_LABEL[tier]} video`} aria-current={active ? "true" : undefined} data-testid={`tier-video-${tier}`}
      className="min-w-0">
      <figcaption className="mb-1">
        <span className={`inline-block rounded-full border px-2.5 py-1 text-xs font-semibold ${TIER_TONE[tier]}`}>
          {TIER_LABEL[tier]} video
        </span>
      </figcaption>
      {!url ? (
        <div className="flex aspect-video w-full items-center justify-center rounded-xl border border-dashed border-border bg-muted p-4 text-center text-sm text-muted-foreground">
          No {TIER_LABEL[tier].toLowerCase()} video for this session
        </div>
      ) : !yt ? (
        <video src={offlineMediaUrl(url)} controls preload="metadata" playsInline className={`aspect-video w-full rounded-xl border bg-muted ${active ? "border-primary/60" : "border-border"}`} />
      ) : online ? (
        <iframe title={`${TIER_LABEL[tier]} session video`} src={yt} allowFullScreen loading="lazy" allow="encrypted-media; picture-in-picture; fullscreen"
          className={`aspect-video w-full rounded-xl border bg-muted ${active ? "border-primary/60" : "border-border"}`} />
      ) : (
        <div className="flex aspect-video w-full items-center justify-center rounded-xl border border-border bg-muted p-4 text-center text-sm text-muted-foreground">
          <span><Youtube className="mx-auto mb-2 h-6 w-6" />Internet needed to watch this YouTube video. The activities work offline.</span>
        </div>
      )}
    </figure>
  );
}

function youtubeEmbed(url: string): string | null {
  const m = url.match(/(?:youtu\.be\/|v=|embed\/|shorts\/)([\w-]{11})/);
  return m ? `https://www.youtube.com/embed/${m[1]}` : null;
}

/** Same order as the signed-in student view: Class → Subject → Topic → Subtopic → Session. */
function SchoolBrowser({ school, attempts, onOpen, start, onQuestions }: {
  onQuestions: (subject: PackSubject) => void;
  school: PackSchool; attempts: LocalAttempt[]; onOpen: (s: PackSession, trail: string) => void; start?: number[];
}) {
  const [ci, setCi] = useState(start?.[0] ?? 0);
  const [si, setSi] = useState(start?.[1] ?? 0);
  const [ti, setTi] = useState(start?.[2] ?? 0);
  const [ui, setUi] = useState(start?.[3] ?? 0);
  // Remember the last class/subject/topic/subtopic for each school.
  const [restored, setRestored] = useState(!!start);
  useEffect(() => {
    if (start) return;
    void getKv<number[]>(`browse:${school.id}`).then((p) => { if (p) { setCi(p[0] ?? 0); setSi(p[1] ?? 0); setTi(p[2] ?? 0); setUi(p[3] ?? 0); } }).finally(() => setRestored(true));
  }, [school.id, start]);
  useEffect(() => { if (restored) void setKv(`browse:${school.id}`, [ci, si, ti, ui]); }, [ci, si, ti, ui, restored, school.id]);
  const cls = school.classes[ci];
  const subj = cls?.subjects[si];
  const topic = subj?.topics[ti];
  const sub = topic?.subtopics[ui];
  const col = (title: string, items: { id: string; name: string }[], sel: number, pick: (i: number) => void) => (
    <div className="min-w-0 rounded-xl border border-border bg-card p-2">
      <p className="px-2 pb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{title}</p>
      {items.map((it, i) => (
        <button key={it.id} type="button" onClick={() => pick(i)}
          className={`block w-full truncate rounded-lg px-3 py-2 text-left text-sm ${i === sel ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}>
          {it.name}
        </button>
      ))}
      {!items.length && <p className="px-2 py-2 text-xs text-muted-foreground">None yet</p>}
    </div>
  );
  return (
    <>
      <h1 className="text-2xl font-bold">{school.name}</h1>
      <p className="mb-4 text-sm text-muted-foreground">{school.schoolName}</p>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {col("Class", school.classes, ci, (i) => { setCi(i); setSi(0); setTi(0); setUi(0); })}
        {col("Subject", cls?.subjects ?? [], si, (i) => { setSi(i); setTi(0); setUi(0); })}
        {col("Topic", subj?.topics ?? [], ti, (i) => { setTi(i); setUi(0); })}
        {col("Subtopic", topic?.subtopics ?? [], ui, setUi)}
      </div>
      {subj && <button className="mt-4 rounded-full border px-4 py-2" onClick={() => onQuestions(subj)}>View Questions · {subj.name}</button>}
      <h2 className="mb-2 mt-5 text-sm font-semibold uppercase tracking-wider text-muted-foreground">Sessions</h2>
      <div className="space-y-2">
        {(sub?.sessions ?? []).map((session, n) => {
          const done = attempts.some((a) => a.sessionId === session.id);
          const trail = [cls?.name, subj?.name, topic?.name, sub?.name].join(" › ");
          return (
            <button key={session.id} type="button" onClick={() => onOpen(session, trail)}
              className="flex w-full items-center gap-3 rounded-xl border border-border bg-card p-4 text-left hover:border-primary">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-semibold">{n + 1}</span>
              <span className="min-w-0 flex-1 font-semibold">{session.title}</span>
              {done && <Check className="h-5 w-5 text-primary" />}
            </button>
          );
        })}
        {!sub?.sessions.length && <p className="text-sm text-muted-foreground">No sessions yet.</p>}
      </div>
    </>
  );
}
