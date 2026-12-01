import { AcademiaCatalogRowMenu } from "@/components/academia/AcademiaCatalogRowMenu";
/**
 * Teacher Academia (Shared Workspace): School Classes read-only, only the
 * teacher's assigned Subjects, and Add Topic / Subtopic / Session.
 */
import { useMemo, useRef } from "react";
import { useScrollMemory } from "@/hooks/useScrollMemory";
import { scrollMemoryKey } from "@/lib/nav/scrollMemory";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@/lib/router-compat";
import { ArrowLeft, Loader2 } from "lucide-react";
import WorkspaceLayout from "@/components/workspace/WorkspaceLayout";
import AcademiaHeader from "@/components/academia/AcademiaHeader";
import StudentAcademiaView from "@/components/academia/StudentAcademiaView";
import { toast } from "sonner";
import { useWorkspace } from "@/lib/accounts/useWorkspace";
import { useAuth } from "@/lib/auth/AuthProvider";
import { useAcademiaDrillTrail } from "@/hooks/useAcademiaDrillTrail";
import { Column } from "./SchoolAcademiaPage";
import {
  academiaForWorkspace,
  addClass,
  addSubject,
  addSession,
  addSubtopic,
  addTopic,
  loadAcademiaTree,
  mySubjectIds,
  isAcademiaOrgOwner,
} from "@/lib/academia/api";

const TeacherAcademiaPage = () => {
  const { active, activeOrgId, isLoading } = useWorkspace();
  const { user } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();

  const shared = active?.kind === "school";
  // Only a school owns an Academia. A personal workspace sees the same
  // Academia view as a student (teacher tools appear inside each Session).
  const personal = false;
  const academiaQ = useQuery({
    queryKey: ["academia-org", activeOrgId],
    enabled: !!activeOrgId && shared,
    queryFn: () => academiaForWorkspace(activeOrgId!, false),
  });
  const academia = academiaQ.data;
  const ownerQ = useQuery({
    queryKey: ["academia-org-owner", academia?.org_id],
    enabled: !!academia?.org_id,
    queryFn: () => isAcademiaOrgOwner(academia!.org_id),
  });
  const isOrgOwner = ownerQ.data === true;
  const treeQ = useQuery({
    queryKey: ["academia-tree", academia?.id],
    enabled: !!academia,
    queryFn: () => loadAcademiaTree(academia!.id),
  });
  const mineQ = useQuery({ queryKey: ["academia-mine"], queryFn: () => mySubjectIds() });
  const tree = treeQ.data;
  const mine = useMemo(() => new Set(mineQ.data ?? []), [mineQ.data]);
  const drill = useAcademiaDrillTrail({
    active: shared && !!academia,
    academiaId: academia?.id ?? null,
    catalogReady: shared && treeQ.isSuccess && mineQ.isSuccess && !!academia,
    syncUrl: shared && !!academia,
    classes: tree?.classes ?? [],
    subjects: (tree?.subjects ?? []).filter((s) => mine.has(s.id)),
    topics: tree?.topics ?? [],
    subtopics: tree?.subtopics ?? [],
  });
  const { classId, subjectId, topicId, subtopicId } = drill;
  // Coming back (e.g. Back from a Session) lands where the teacher was.
  const gridRef = useRef<HTMLDivElement | null>(null);
  useScrollMemory(gridRef, academia ? scrollMemoryKey("academia-catalog", academia.id) : null, {
    blockSelector: ":scope > section",
    ready: treeQ.isSuccess && mineQ.isSuccess,
  });

  const run = async (fn: () => Promise<unknown>, key: unknown[]) => {
    try {
      await fn();
      await qc.invalidateQueries({ queryKey: key });
    } catch (e) {
      toast.error((e as Error).message || "That didn't save.");
    }
  };

  const shell = (body: React.ReactNode) => (
    <WorkspaceLayout title="Academia" collapsibleNav>
      <div className="mx-auto w-full max-w-7xl px-2 py-4">
        <Link to="/teaching-hub" className="mb-4 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Teaching Hub
        </Link>
        {body}
      </div>
    </WorkspaceLayout>
  );

  if (!isLoading && !shared) {
    return (
      <WorkspaceLayout title="Academia" collapsibleNav>
        <StudentAcademiaView syncUrl />
      </WorkspaceLayout>
    );
  }
  if (isLoading || academiaQ.isLoading) {
    return shell(
      <div className="flex items-center gap-2 py-16 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Opening Academia…
      </div>,
    );
  }
  if (!academia) {
    return shell(
      <p className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
        {shared ? `${active?.name} hasn't opened its Academia yet.` : "Your Academia could not be opened."}
      </p>,
    );
  }

  const classes = tree?.classes ?? [];
  const subjects = (tree?.subjects ?? []).filter((s) => s.class_id === classId && (personal || mine.has(s.id)));
  const topics = (tree?.topics ?? []).filter((t) => t.subject_id === subjectId);
  const subtopics = (tree?.subtopics ?? []).filter((s) => s.topic_id === topicId);
  const sessions = drill.sessions;
  const treeKey = ["academia-tree", academia.id];

  return shell(
    <>
      <AcademiaHeader
        academia={academia}
        ownerName={shared ? active?.name ?? academia.name : "My Academia"}
        canEdit={personal}
        queryKey={["academia-org", activeOrgId]}
      />
      <p className="mb-5 text-sm text-muted-foreground">
        {personal ? "Your personal Academia — build every level yourself." : "You can build inside the Subjects the school assigned to you."}
      </p>
      <div ref={gridRef} className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
        <Column
          title="Classes"
          menu={(id) => <AcademiaCatalogRowMenu kind="class" item={classes.find(item => item.id === id) ?? { id, name: "Class" }} userId={user?.id} isOrgOwner={isOrgOwner} />}
          items={classes}
          selected={classId}
          onSelect={drill.selectClass}
          onAdd={personal ? (name) => run(() => addClass(academia.id, name, classes.length), treeKey) : undefined}
          addLabel="New class"
          empty={personal ? "Add your first Class." : "The school hasn't added Classes yet."}
        />
        <Column
          title={personal ? "Subjects" : "My Subjects"}
          menu={(id) => <AcademiaCatalogRowMenu kind="subject" item={subjects.find(s => s.id === id) ?? { id, name: "Subject" }} userId={user?.id} isOrgOwner={isOrgOwner} />}
          items={subjects}
          onAdd={personal && classId ? (name) => run(() => addSubject(classId, name, subjects.length), treeKey) : undefined}
          addLabel="New subject"
          selected={subjectId}
          onSelect={drill.selectSubject}
          reveal={classId}
          empty={classId ? "No Subjects in this Class are assigned to you." : "Choose a Class first."}
        />
        <Column
          title="Topics"
          menu={(id) => <AcademiaCatalogRowMenu kind="topic" item={topics.find(item => item.id === id) ?? { id, name: "Topic" }} userId={user?.id} isOrgOwner={isOrgOwner} />}
          items={topics}
          selected={topicId}
          onSelect={drill.selectTopic}
          reveal={subjectId}
          onAdd={subjectId ? (name) => run(() => addTopic(subjectId, name, topics.length), treeKey) : undefined}
          empty={subjectId ? "Add your first Topic." : "Choose a Subject first."}
          addLabel="New topic"
        />
        <Column
          title="Subtopics"
          menu={(id) => <AcademiaCatalogRowMenu kind="subtopic" item={subtopics.find(item => item.id === id) ?? { id, name: "Subtopic" }} userId={user?.id} isOrgOwner={isOrgOwner} />}
          items={subtopics}
          selected={subtopicId}
          onSelect={drill.selectSubtopic}
          reveal={topicId}
          onAdd={topicId ? (name) => run(() => addSubtopic(topicId, name, subtopics.length), treeKey) : undefined}
          empty={topicId ? "Add a Subtopic." : "Choose a Topic first."}
          addLabel="New subtopic"
        />
        <Column
          title="Sessions"
          menu={(id) => <AcademiaCatalogRowMenu kind="session" item={sessions.find(item => item.id === id) ?? { id, title: "Session" }} userId={user?.id} isOrgOwner={isOrgOwner} />}
          items={sessions.map((s, i) => ({ id: s.id, name: `${i + 1}. ${s.title}` }))}
          selected={drill.sessionId}
          reveal={subtopicId}
          onSelect={(id) => { drill.selectSession(id); navigate(`/academia/session/${id}`); }}
          onAdd={
            subtopicId
              ? (name) =>
                  run(async () => {
                    const id = await addSession(subtopicId, name, sessions.length);
                    drill.selectSession(id);
                    navigate(`/academia/session/${id}`);
                  }, ["academia-sessions", subtopicId])
              : undefined
          }
          empty={subtopicId ? "Add a Session, then open it to add Activities." : "Choose a Subtopic first."}
          addLabel="New session"
        />
      </div>
    </>,
  );
};

export default TeacherAcademiaPage;
