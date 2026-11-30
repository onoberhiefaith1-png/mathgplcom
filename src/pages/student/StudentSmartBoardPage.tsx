import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "@/lib/router-compat";
import { ArrowLeft, Loader2, Presentation } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useLiveChannel } from "@/lib/stability/useLiveChannel";
import { usePolling } from "@/lib/stability/usePolling";

import PresentationView from "@/components/smartboard/PresentationView";
import { ClassroomAcademiaHost } from "@/components/smartboard/ClassroomAcademiaStage";
import { ClassroomAudio } from "@/components/smartboard/ClassroomAudio";
import {
  AudioBoundary,
  BoardBoundary,
} from "@/components/smartboard/ClassroomResilience";
import {
  boardRowChangesView,
  resolveStudentBoardState,
  sameStudentBoardState,
} from "@/lib/smartboard/studentBoardState";

type ClassBoardState = {
  name: string;
  accessEnabled: boolean;
  notebookId: string | null;
  follow: "academia" | "lesson" | "waiting";
};

/**
 * Participant SmartBoard — mirrors the teacher's REAL board. View-only by
 * default; if the teacher makes this student the Active Student, editing
 * rights are granted live (handled inside PresentationView via the shared
 * class_smartboard_state row). Access itself is gated by the class
 * smartboard_visibility flag and reflected in realtime.
 */
const StudentSmartBoardPage = () => {
  const { classId } = useParams<{ classId: string }>();
  const navigate = useNavigate();
  const [authorized, setAuthorized] = useState<boolean | null>(null);
  const [accessEnabled, setAccessEnabled] = useState(false);
  const [activeNotebookId, setActiveNotebookId] = useState<string | null>(null);
  const [follow, setFollow] = useState<"academia" | "lesson" | "waiting">(
    "waiting",
  );
  const [className, setClassName] = useState<string>("");
  const lastLoadedRef = useRef<ClassBoardState | null>(null);
  // Navigation identity can change on every route update; the identity check
  // must not re-run (and re-read the class) because of it.
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;

  // Applies a state only when it differs, so a re-read that finds the same
  // lesson never re-renders (let alone remounts) the board.
  const applyState = useCallback((next: ClassBoardState | null) => {
    if (!next || sameStudentBoardState(lastLoadedRef.current, next)) return next;
    lastLoadedRef.current = next;
    setClassName(next.name);
    setAccessEnabled(next.accessEnabled);
    setActiveNotebookId(next.notebookId);
    setFollow(next.follow);
    return next;
  }, []);

  const loadBoardState =
    useCallback(async (): Promise<ClassBoardState | null> => {
      if (!classId) return null;
      const cls = await supabase
        .from("classes")
        .select("name, smartboard_visibility")
        .eq("id", classId)
        .maybeSingle();
      if (cls.error) {
        console.warn("[student-smartboard] class state load failed", cls.error.message);
        return lastLoadedRef.current;
      }
      const row = await supabase
        .from("class_smartboard_state")
        .select("notebook_id, state_json")
        .eq("class_id", classId)
        .maybeSingle();
      if (row.error) console.warn("[student-smartboard] board state load failed", row.error.message);
      const liveId = (row.data as { notebook_id?: string | null } | null)?.notebook_id ?? null;
      // A deleted lesson note must never turn the student board into a dead
      // "Notebook not found" screen: treat it as "waiting for the teacher".
      // Only checked when the lesson changes, and only a real "not found" counts.
      const note = !row.error && liveId && liveId !== lastLoadedRef.current?.notebookId
        ? await supabase.from("notebooks").select("id").eq("id", liveId).maybeSingle()
        : undefined;
      const next = resolveStudentBoardState(lastLoadedRef.current, {
        cls: cls as never,
        row: row as never,
        note: note as never,
      });
      return applyState(next);
    }, [classId, applyState]);

  // Coalesce bursts of row writes into one read.
  const reloadTimerRef = useRef<number | undefined>(undefined);
  const scheduleReload = useCallback(() => {
    window.clearTimeout(reloadTimerRef.current);
    reloadTimerRef.current = window.setTimeout(() => { void loadBoardState(); }, 250);
  }, [loadBoardState]);
  useEffect(() => () => window.clearTimeout(reloadTimerRef.current), []);

  // Identity firewall + initial state load
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!classId) return;
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) {
        navigateRef.current(`/auth?redirect=/student/class/${classId}/smartboard`);
        return;
      }
      const { data: cls } = await supabase
        .from("classes")
        .select("owner_id")
        .eq("id", classId)
        .maybeSingle();
      const isOwner =
        (cls as { owner_id?: string } | null)?.owner_id === userData.user.id;
      const { data: membership } = await supabase
        .from("class_members")
        .select("class_id")
        .eq("class_id", classId)
        .eq("user_id", userData.user.id)
        .maybeSingle();
      if (!isOwner && !membership) {
        navigateRef.current("/join");
        return;
      }

      await loadBoardState();
      if (cancelled) return;
      setAuthorized(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [classId, loadBoardState]);

  // Follow the teacher's class-board row with one source of truth. One managed
  // subscription (replaced, never stacked) plus a visibility-aware safety poll
  // so a missed realtime event can never leave a student on a blank board.
  useLiveChannel({
    key: `student-class-smartboard-${classId ?? "none"}`,
    enabled: !!classId && !!authorized,
    build: (channel) => {
      channel
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "class_smartboard_state",
            filter: `class_id=eq.${classId}`,
          },
          (payload: { new?: { notebook_id?: string | null; state_json?: unknown } | null }) => {
            // The teacher's board writes this row about once a second. Only a
            // change of lesson or surface needs a re-read; the live board
            // itself arrives over the sync channel inside PresentationView.
            if (!boardRowChangesView(lastLoadedRef.current, payload?.new)) return;
            scheduleReload();
          },
        )
        .on(
          "postgres_changes",
          {
            event: "UPDATE",
            schema: "public",
            table: "classes",
            filter: `id=eq.${classId}`,
          },
          () => {
            scheduleReload();
          },
        );
    },
    onJoined: () => {
      void loadBoardState();
    },
  });

  // Safety net only — live board deltas arrive over the realtime broadcast
  // channel inside PresentationView/useSmartboardSync, not from this poll.
  usePolling("student-class-board", () => loadBoardState(), 20000, {
    enabled: !!classId && !!authorized,
  });

  if (authorized === null) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-muted-foreground">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading SmartBoard…
      </div>
    );
  }

  // Academia opened with no lesson note: the durable row names that surface.
  // A lesson that is showing Academia stays on the lesson route; PresentationView
  // follows the teacher's snapshot there.
  if (accessEnabled && follow === "academia" && classId) {
    return (
      <div className="relative flex h-screen min-h-screen w-screen flex-col overflow-hidden bg-background">
        <Link
          to={`/student/class/${classId}`}
          aria-label="Back to class"
          className="absolute left-3 top-3 z-50 inline-flex items-center gap-1.5 rounded-full border border-border bg-background/70 px-3 py-1.5 text-xs text-foreground backdrop-blur hover:bg-background"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> {className || "Class"}
        </Link>
        {authorized && (
          <AudioBoundary>
            <ClassroomAudio classId={classId} teacher={false} />
          </AudioBoundary>
        )}
        <div className="min-h-0 flex-1 pt-12">
          <ClassroomAcademiaHost classId={classId} role="student" />
        </div>
      </div>
    );
  }

  // Live mirror of the teacher's real board (view-only unless made Active Student).
  if (accessEnabled && activeNotebookId) {
    return (
      <div className="relative h-screen min-h-screen w-screen overflow-hidden bg-background">
        <Link
          to={`/student/class/${classId}`}
          aria-label="Back to class"
          className="fixed left-3 top-3 z-50 inline-flex items-center gap-1.5 rounded-full border border-border bg-background/70 px-3 py-1.5 text-xs text-foreground backdrop-blur hover:bg-background"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> {className || "Class"}
        </Link>
        {/* Remount on switch so nothing from the previous lesson note lingers. */}
        {classId && authorized && (
          <AudioBoundary>
            <ClassroomAudio classId={classId} teacher={false} />
          </AudioBoundary>
        )}
        <BoardBoundary key={activeNotebookId}>
          <PresentationView
            notebookId={activeNotebookId}
            classId={classId}
            role="student"
          />
        </BoardBoundary>
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full bg-gradient-to-b from-background via-background to-muted/20 text-foreground">
      <header className="flex items-center justify-between px-6 py-5">
        <Link
          to={`/student/class/${classId}`}
          className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> {className || "Class"}
        </Link>
        <h1 className="inline-flex items-center gap-2 text-lg font-semibold tracking-wide">
          <Presentation className="h-5 w-5" /> SmartBoard
        </h1>
        <div className="w-24" />
      </header>

      <main className="mx-auto w-full max-w-4xl px-6 py-4">
        <div className="rounded-2xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
          Your teacher hasn't opened the SmartBoard yet. This page will update
          automatically.
        </div>
      </main>
    </div>
  );
};

export default StudentSmartBoardPage;
