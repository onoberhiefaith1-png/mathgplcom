/**
 * NB-9 permissions for "Add to MCQ". An Academia belongs to a school:
 * - the school admin (owner, admin or manager) may link any activity to any
 *   MCQ set (paper) of the school, and edit or remove any link;
 * - a teacher may link only an activity they created to an MCQ set they
 *   created, and edit or remove only links they made;
 * - everyone may still view and Play public activities (not decided here).
 * The same rules are in RLS (migration 20261201090000).
 */
export interface LinkActor { userId: string | null | undefined; isSchoolAdmin: boolean }

/** "Add to MCQ" shows on this activity. */
export function canAddActivityToMcq(actor: LinkActor, activity: { created_by?: string | null }): boolean {
  if (actor.isSchoolAdmin) return true;
  return !!actor.userId && activity.created_by === actor.userId;
}

/** The picker lists this MCQ set. */
export function canLinkIntoPaper(actor: LinkActor, paper: { created_by?: string | null }): boolean {
  if (actor.isSchoolAdmin) return true;
  return !!actor.userId && paper.created_by === actor.userId;
}

/** Only the MCQ sets this person may link into. */
export function linkablePapers<T extends { created_by?: string | null }>(actor: LinkActor, papers: T[]): T[] {
  return papers.filter((p) => canLinkIntoPaper(actor, p));
}

/** Change or remove an existing link: its creator or a school admin. */
export function canEditMcqLink(actor: LinkActor, link: { created_by?: string | null } | null | undefined): boolean {
  if (!link) return true;
  if (actor.isSchoolAdmin) return true;
  return !!actor.userId && link.created_by === actor.userId;
}

/** Whole check for one save; null = allowed, otherwise the reason to show. */
export function linkDeniedReason(
  actor: LinkActor,
  activity: { created_by?: string | null },
  paper: { created_by?: string | null },
  existing?: { created_by?: string | null } | null,
): string | null {
  if (!canAddActivityToMcq(actor, activity)) return "You can only add activities you created.";
  if (!canLinkIntoPaper(actor, paper)) return "You can only add to MCQ sets you created.";
  if (!canEditMcqLink(actor, existing)) return "Another teacher linked this question. Only they or a school admin can change it.";
  return null;
}
