import type { PackSchool, PackSubject } from "@/lib/offline/academiaStore";
import type { OfflinePaper } from "@/lib/offline/extendedActivities";

/** Case- and whitespace-insensitive subject key used to roll years together. */
export function normalizeSubjectKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

export type RolledPastQuestionSubject = {
  key: string;
  name: string;
  papers: OfflinePaper[];
};

/**
 * One entry per subject name in a school. Mathematics papers from every
 * class/year (Year 1, 2, 3, …) roll up under a single "Mathematics". Classes
 * and years are not part of the result. The first spelling of a name is kept.
 * Duplicate paper ids are dropped.
 */
export function rollupPastQuestionSubjects(school: PackSchool | null | undefined): RolledPastQuestionSubject[] {
  if (!school) return [];
  const map = new Map<string, { name: string; papers: OfflinePaper[]; seen: Set<string> }>();
  for (const cls of school.classes) {
    for (const subject of cls.subjects) {
      const key = normalizeSubjectKey(subject.name);
      if (!key) continue;
      let entry = map.get(key);
      if (!entry) {
        entry = { name: subject.name.trim(), papers: [], seen: new Set() };
        map.set(key, entry);
      }
      for (const paper of subject.papers ?? []) {
        if (entry.seen.has(paper.id)) continue;
        entry.seen.add(paper.id);
        entry.papers.push(paper);
      }
    }
  }
  return [...map.entries()].map(([key, entry]) => ({ key, name: entry.name, papers: entry.papers }));
}

/** Synthetic subject used to reopen a rolled-up paper in the existing player. */
export function rolledSubjectAsPack(rolled: RolledPastQuestionSubject): PackSubject {
  return { id: rolled.key, name: rolled.name, papers: rolled.papers, topics: [] };
}
