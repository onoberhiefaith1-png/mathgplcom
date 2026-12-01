import { ChevronRight, FileText } from "lucide-react";
import type { OfflinePaper } from "@/lib/offline/extendedActivities";
import type { RolledPastQuestionSubject } from "@/lib/offline/pastQuestionSubjects";

/** Subjects-only Past Questions list for the Learn tab (no classes or years). */
export function LearnPastQuestions({ subjects, onOpen }: {
  subjects: RolledPastQuestionSubject[];
  onOpen: (subject: RolledPastQuestionSubject) => void;
}) {
  return (
    <section data-testid="past-questions-subjects" aria-label="Past Questions subjects" className="space-y-3">
      {!subjects.length && (
        <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">No subjects in this school yet.</p>
      )}
      {subjects.map((s) => {
        const n = s.papers.length;
        return (
          <button
            key={s.key}
            type="button"
            data-testid={`past-questions-subject-${s.key}`}
            onClick={() => onOpen(s)}
            className="flex w-full items-center gap-3 rounded-xl border border-border bg-card p-4 text-left hover:border-primary"
          >
            <div className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><FileText className="h-6 w-6" /></div>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{s.name}</span>
              <span className="text-sm text-muted-foreground">{n ? `${n} paper${n === 1 ? "" : "s"}` : "No papers yet"}</span>
            </span>
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          </button>
        );
      })}
    </section>
  );
}

/** Rolled-up papers for one subject (every class/year combined). */
export function LearnPastQuestionPapers({ subjectName, papers, onOpen }: {
  subjectName: string;
  papers: OfflinePaper[];
  onOpen: (paper: OfflinePaper) => void;
}) {
  return (
    <section data-testid="past-questions-papers" aria-label={`${subjectName} past questions`}>
      <h1 className="mb-4 text-2xl font-bold">{subjectName}</h1>
      <div className="space-y-3">
        {papers.map((paper) => (
          <button key={paper.id} type="button" className="block w-full rounded-xl border border-border bg-card p-4 text-left hover:border-primary" onClick={() => onOpen(paper)}>
            <strong>{paper.title}</strong>
            <span className="ml-3 text-sm text-muted-foreground">{paper.questions.length} question{paper.questions.length === 1 ? "" : "s"}</span>
          </button>
        ))}
      </div>
      {!papers.length && <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">No past questions in this subject yet. Use Update when new papers are added.</p>}
    </section>
  );
}
