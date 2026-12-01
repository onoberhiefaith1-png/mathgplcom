import { ChevronRight, FileText } from "lucide-react";
import type { PackClass, PackSubject } from "@/lib/offline/academiaStore";
import type { OfflinePaper } from "@/lib/offline/extendedActivities";

export function ChangeClassSubject({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" data-testid="change-class-subject" onClick={onClick}
      className="shrink-0 text-sm font-semibold text-primary hover:underline">
      Change class/subject
    </button>
  );
}

/** First Past Questions step: pick a class (year) in the current school. */
export function LearnPastQuestionClasses({ classes, onOpen }: {
  classes: PackClass[];
  onOpen: (cls: PackClass) => void;
}) {
  return (
    <section data-testid="past-questions-classes" aria-label="Choose a class" className="space-y-3">
      <h1 className="mb-4 text-2xl font-bold">Choose a class</h1>
      {!classes.length && (
        <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">No classes in this school yet.</p>
      )}
      {classes.map((cls) => {
        const subjects = cls.subjects.length;
        const papers = cls.subjects.reduce((n, s) => n + (s.papers?.length ?? 0), 0);
        return (
          <button
            key={cls.id}
            type="button"
            data-testid={`past-questions-class-${cls.id}`}
            onClick={() => onOpen(cls)}
            className="flex w-full items-center gap-3 rounded-xl border border-border bg-card p-4 text-left hover:border-primary"
          >
            <div className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><FileText className="h-6 w-6" /></div>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{cls.name}</span>
              <span className="text-sm text-muted-foreground">
                {subjects ? `${subjects} subject${subjects === 1 ? "" : "s"}` : "No subjects yet"}
                {papers ? ` · ${papers} paper${papers === 1 ? "" : "s"}` : ""}
              </span>
            </span>
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          </button>
        );
      })}
    </section>
  );
}

/** Second step: pick a subject that belongs to the chosen class only. */
export function LearnPastQuestionSubjects({ classTitle, subjects, onOpen, onChange }: {
  classTitle: string;
  subjects: PackSubject[];
  onOpen: (subject: PackSubject) => void;
  onChange: () => void;
}) {
  return (
    <section data-testid="past-questions-subjects" aria-label={`${classTitle} subjects`} className="space-y-3">
      <div className="mb-4 flex items-end justify-between gap-3">
        <h1 className="text-2xl font-bold">{classTitle}</h1>
        <ChangeClassSubject onClick={onChange} />
      </div>
      {!subjects.length && (
        <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">No subjects in this class yet.</p>
      )}
      {subjects.map((s) => {
        const n = s.papers?.length ?? 0;
        return (
          <button
            key={s.id}
            type="button"
            data-testid={`past-questions-subject-${s.id}`}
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

/** Third step: past questions for one class and subject, ready to attempt. */
export function LearnPastQuestionPapers({ classTitle, subjectName, papers, onOpen, onChange, resumePaperId }: {
  classTitle: string;
  subjectName: string;
  papers: OfflinePaper[];
  onOpen: (paper: OfflinePaper) => void;
  onChange: () => void;
  resumePaperId?: string | null;
}) {
  return (
    <section data-testid="past-questions-papers" aria-label={`${subjectName} past questions`}>
      <div className="mb-4 flex items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{subjectName}</h1>
          <p className="text-sm text-muted-foreground">{classTitle}</p>
        </div>
        <ChangeClassSubject onClick={onChange} />
      </div>
      <div className="space-y-3">
        {papers.map((paper) => (
          <button
            key={paper.id}
            type="button"
            data-testid={`past-questions-paper-${paper.id}`}
            className={`block w-full rounded-xl border bg-card p-4 text-left hover:border-primary ${resumePaperId === paper.id ? "border-primary" : "border-border"}`}
            onClick={() => onOpen(paper)}
          >
            <strong>{paper.title}</strong>
            <span className="ml-3 text-sm text-muted-foreground">{paper.questions.length} question{paper.questions.length === 1 ? "" : "s"}</span>
            {resumePaperId === paper.id && <span className="ml-2 text-xs font-semibold text-primary">Continue</span>}
          </button>
        ))}
      </div>
      {!papers.length && <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">No past questions in this subject yet. Use Update when new papers are added.</p>}
    </section>
  );
}
