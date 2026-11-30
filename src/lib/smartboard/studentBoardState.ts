// What the student's class SmartBoard page shows: the lesson board, the
// Academia stage, or the "waiting for your teacher" lobby.
//
// WHY THIS EXISTS. The page re-read its state on every write to the class
// board row — and the teacher's board writes that row about once a second
// while teaching. Any one of those reads failing or timing out (the database
// was hitting statement timeouts) used to switch the page to "no lesson",
// which unmounted the board; the next good read mounted it again from
// scratch. In a class with students that looped: content, floating numbers,
// then the full loading screen, over and over.
//
// The rules now:
//   * A failed read never changes what is showing — the last good state stays.
//   * A note only counts as gone when the database answered and it was not there.
//   * A row write that does not change the lesson or the surface is ignored
//     without any read (the live board moves over the sync channel, not here).

import { studentBoardFollow } from "@/lib/smartboard/classroomAcademia";

export type StudentBoardFollow = "academia" | "lesson" | "waiting";

export type StudentBoardState = {
  name: string;
  accessEnabled: boolean;
  notebookId: string | null;
  follow: StudentBoardFollow;
};

type DbError = { message?: string } | null | undefined;

export type StudentBoardReads = {
  cls: { data: { name?: string | null; smartboard_visibility?: string | null } | null; error?: DbError };
  row?: { data: { notebook_id?: string | null; state_json?: unknown } | null; error?: DbError };
  /** Existence check of the row's note; omitted when the row names none. */
  note?: { data: { id: string } | null; error?: DbError };
};

/** Next state from one round of reads; `prev` wins wherever a read failed. */
export function resolveStudentBoardState(prev: StudentBoardState | null, reads: StudentBoardReads): StudentBoardState | null {
  if (reads.cls.error) return prev;
  const name = reads.cls.data?.name ?? prev?.name ?? "";
  const accessEnabled = reads.cls.data?.smartboard_visibility === "student_access_enabled";
  if (!reads.row || reads.row.error) {
    // Keep the board that is open; only the class flags were read.
    return prev ? { ...prev, name, accessEnabled } : { name, accessEnabled, notebookId: null, follow: "waiting" };
  }
  let notebookId = reads.row.data?.notebook_id ?? null;
  if (notebookId && reads.note) {
    // A failed check is not "deleted": the row still names the note.
    if (!reads.note.error && !reads.note.data) {
      notebookId = null; // really deleted
    }
  }
  const follow = studentBoardFollow({ notebookId, state: reads.row.data?.state_json });
  return { name, accessEnabled, notebookId, follow };
}

/** True when a row write could change what the page shows (worth a re-read). */
export function boardRowChangesView(prev: StudentBoardState | null, nextRow: { notebook_id?: string | null; state_json?: unknown } | null | undefined): boolean {
  if (!prev || !nextRow) return true;
  const notebookId = nextRow.notebook_id ?? null;
  if (notebookId !== prev.notebookId) return true;
  return studentBoardFollow({ notebookId, state: nextRow.state_json }) !== prev.follow;
}

export const sameStudentBoardState = (a: StudentBoardState | null, b: StudentBoardState | null) =>
  !!a && !!b && a.name === b.name && a.accessEnabled === b.accessEnabled && a.notebookId === b.notebookId && a.follow === b.follow;
