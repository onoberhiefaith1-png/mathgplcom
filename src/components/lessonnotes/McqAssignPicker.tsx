// Assign → Multiple Choice: link THIS lesson-note solution (with its Floating
// Numbers) to one question that already exists in a subject's MCQ paper.
// Class → Subject → Paper → row of 10 → question. The question text is never
// copied; only the solution travels.
// NB-9 path (b): with `activityId`, the same picker instead links an existing
// Academia activity to the chosen question (academia_mcq_links), so the
// student's Solution menu offers that activity's Practice / Play.
import { useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { InstantPickList } from "@/components/common/InstantPickList";
import { toast } from "@/hooks/use-toast";
import { academiaForOrg, loadAcademiaTree, mySubjectIds, type AcademiaRow } from "@/lib/academia/api";
import { linkSolution, listPapers, type McqPaper } from "@/lib/academia/mcq/api";
import { linkActivityToMcq, listMcqLinks, loadLinkActor, type McqActivityLink, type McqLinkSide } from "@/lib/academia/mcq/links";
import { canEditMcqLink, linkablePapers, type LinkActor } from "@/lib/academia/mcq/linkPermissions";

type Tree = Awaited<ReturnType<typeof loadAcademiaTree>>;

const McqAssignPicker = ({ notebookId, subsectionId, orgId, onDone, activityId, activitySides }: {
  notebookId: string;
  subsectionId: string | null;
  defaultTitle?: string;
  orgId: string | null;
  onDone: () => void;
  /** Path (b): link this Academia activity instead of a lesson-note solution. */
  activityId?: string;
  /** The sides that activity can open (Practice / Play). */
  activitySides?: McqLinkSide[];
}) => {
  const activityMode = !!activityId;
  const [sides, setSides] = useState<McqLinkSide[]>(activitySides ?? ["practice", "play"]);
  const [linked, setLinked] = useState<Map<number, McqActivityLink>>(new Map());
  // Path (b): a school admin sees every subject and MCQ set; a teacher only
  // their subjects and the MCQ sets they created.
  const [actor, setActor] = useState<LinkActor | null>(null);
  const [academia, setAcademia] = useState<AcademiaRow | null>(null);
  const [tree, setTree] = useState<Tree | null>(null);
  const [mine, setMine] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [classId, setClassId] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [papers, setPapers] = useState<McqPaper[]>([]);
  const [paperId, setPaperId] = useState("");
  const [range, setRange] = useState<number | null>(null);
  const [n, setN] = useState<number | null>(null);

  useEffect(() => {
    if (!orgId) { setLoading(false); return; }
    let live = true;
    (async () => {
      try {
        const a = await academiaForOrg(orgId);
        const [t, ids, who] = await Promise.all([
          a ? loadAcademiaTree(a.id) : Promise.resolve(null),
          mySubjectIds(),
          activityMode ? loadLinkActor(orgId) : Promise.resolve(null),
        ]);
        if (!live) return;
        setAcademia(a); setTree(t); setMine(new Set(ids)); setActor(who);
      } finally { if (live) setLoading(false); }
    })();
    return () => { live = false; };
  }, [orgId, activityMode]);

  useEffect(() => {
    setPapers([]); setPaperId(""); setRange(null); setN(null);
    if (!subjectId) return;
    let live = true;
    void listPapers(subjectId).then((p) => { if (live) setPapers(p); }).catch(() => undefined);
    return () => { live = false; };
  }, [subjectId]);

  useEffect(() => {
    setLinked(new Map());
    if (!activityMode || !paperId) return;
    let live = true;
    void listMcqLinks(paperId).then((rows) => {
      if (live) setLinked(new Map(rows.map((r) => [r.question_n, r])));
    });
    return () => { live = false; };
  }, [activityMode, paperId]);

  const isAdmin = !!actor?.isSchoolAdmin;
  const subjects = useMemo(
    () => (tree?.subjects ?? []).filter((s) => s.class_id === classId && (isAdmin || mine.has(s.id))),
    [tree, classId, mine, isAdmin],
  );
  const shownPapers = activityMode && actor ? linkablePapers(actor, papers) : papers;
  const paper = shownPapers.find((p) => p.id === paperId) ?? null;
  const existing = n != null ? linked.get(n) ?? null : null;
  const lockedByOther = activityMode && !!actor && !!existing && !canEditMcqLink(actor, existing);
  const qs = paper?.questions ?? [];
  const ranges = Math.ceil(qs.length / 10);
  const inRange = range == null ? [] : qs.slice(range * 10, range * 10 + 10);


  if (loading) return <div className="py-6 text-center text-sm text-muted-foreground"><Loader2 className="mr-2 inline h-4 w-4 animate-spin" /> Opening Academia…</div>;
  if (!academia) return <p className="py-6 text-center text-sm text-muted-foreground">This school hasn't opened its Academia yet.</p>;
  if (!activityMode && !subsectionId) return <p className="py-6 text-center text-sm text-muted-foreground">Open the question whose solution you want to link first.</p>;

  const submit = async () => {
    if (!paper || n == null) return;
    setBusy(true);
    try {
      if (activityMode && activityId) {
        await linkActivityToMcq(paper.id, n, activityId, sides, actor ?? undefined);
        toast({ title: "Added to MCQ", description: `Question ${n} of "${paper.title}" now opens this activity from its Solution menu.` });
      } else {
        if (!subsectionId) return;
        await linkSolution(paper.id, n, notebookId, subsectionId);
        toast({ title: "Solution linked", description: `Question ${n} of "${paper.title}" now has this solution.` });
      }
      onDone();
    } catch (e) {
      toast({ title: "Could not link", description: (e as Error).message, variant: "destructive" });
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-3">
      <InstantPickList label="Class" value={classId} items={tree?.classes ?? []} empty="No classes yet" onChange={(v) => { setClassId(v); setSubjectId(""); }} />
      <InstantPickList label="Subject" value={subjectId} items={subjects} empty={classId ? "No subjects assigned to you" : "Choose a class first"} disabled={!classId} onChange={setSubjectId} />
      <InstantPickList label="Paper" value={paperId} items={shownPapers.map((p) => ({ id: p.id, name: p.title }))} empty={subjectId ? (activityMode && !isAdmin ? "You haven't created an MCQ set on this subject yet" : "No papers on this subject yet") : "Choose a subject first"} disabled={!subjectId} onChange={(v) => { setPaperId(v); setRange(null); setN(null); }} />
      {paper && (
        <div className="space-y-2">
          <Label>Which question? ({qs.length} in this paper)</Label>
          <div className="flex flex-wrap gap-1.5">
            {Array.from({ length: ranges }, (_, i) => (
              <button key={i} type="button" onPointerDown={(e) => { if (e.button === 0) { e.preventDefault(); setRange(i); setN(null); } }} onClick={() => { setRange(i); setN(null); }}
                className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${range === i ? "border-primary bg-primary text-primary-foreground" : "border-input hover:border-primary/50"}`}>
                {i * 10 + 1}–{Math.min(qs.length, i * 10 + 10)}
              </button>
            ))}
          </div>
          {inRange.length > 0 && (
            <ul className="max-h-60 space-y-1 overflow-y-auto rounded-md border border-border p-1">
              {inRange.map((q) => (
                <li key={q.n}>
                  <button type="button" onPointerDown={(e) => { if (e.button === 0) { e.preventDefault(); setN(q.n); } }} onClick={() => setN(q.n)}
                    className={`w-full rounded px-2 py-1.5 text-left text-sm ${n === q.n ? "bg-primary/10 font-semibold text-primary" : "hover:bg-muted"}`}>
                    {q.n}. {q.text.slice(0, 90)}{q.solution ? " · has solution" : ""}{activityMode && linked.has(q.n) ? (linked.get(q.n)!.activity_id === activityId ? " · linked to this activity" : " · has an activity") : ""}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {activityMode && (activitySides?.length ?? 2) > 1 && (
        <fieldset className="space-y-1">
          <legend className="text-sm font-medium">Offer in the Solution menu</legend>
          <div className="flex gap-4 text-sm">
            {(activitySides ?? (["practice", "play"] as McqLinkSide[])).map((side) => (
              <label key={side} className="inline-flex items-center gap-2">
                <input type="checkbox" checked={sides.includes(side)}
                  onChange={(e) => setSides((cur) => e.target.checked ? [...new Set([...cur, side])] : cur.filter((x) => x !== side))} />
                {side === "practice" ? "Practice" : "Play"}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {activityMode && existing && existing.activity_id !== activityId && !lockedByOther && (
        <p className="text-xs text-muted-foreground">Question {n} already opens another activity. Saving replaces it with this one.</p>
      )}
      {lockedByOther && (
        <p className="text-xs text-destructive" role="alert">Another teacher linked question {n}. Only they or a school admin can change it.</p>
      )}
      <Button className="w-full" onClick={submit} disabled={busy || !paper || n == null || (activityMode && (!sides.length || !actor || lockedByOther))}>
        {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} {activityMode ? "Add to MCQ" : "Link solution"}{n != null ? ` ${activityMode ? "question" : "to question"} ${n}` : ""}
      </Button>
    </div>
  );
};

export default McqAssignPicker;
