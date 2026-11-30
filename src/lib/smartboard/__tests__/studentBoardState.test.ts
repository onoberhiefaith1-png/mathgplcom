import { describe, expect, it } from "vitest";
import { boardRowChangesView, resolveStudentBoardState, type StudentBoardState } from "../studentBoardState";

const showing: StudentBoardState = { name: "ssq", accessEnabled: true, notebookId: "nb-1", follow: "lesson" };
const cls = { data: { name: "ssq", smartboard_visibility: "student_access_enabled" } };
const timeout = { message: "canceling statement due to statement timeout" };

describe("student class board state", () => {
  it("keeps the open board when the class read fails", () => {
    expect(resolveStudentBoardState(showing, { cls: { data: null, error: timeout } })).toBe(showing);
  });
  it("keeps the open board when the board-row read fails (used to unmount it)", () => {
    expect(resolveStudentBoardState(showing, { cls, row: { data: null, error: timeout } })).toEqual(showing);
  });
  it("a failed note check is not a deleted note", () => {
    const next = resolveStudentBoardState(showing, { cls, row: { data: { notebook_id: "nb-2", state_json: null } }, note: { data: null, error: timeout } });
    expect(next?.notebookId).toBe("nb-2");
  });
  it("only a real 'not found' sends the class back to waiting", () => {
    const next = resolveStudentBoardState(showing, { cls, row: { data: { notebook_id: "nb-2", state_json: null } }, note: { data: null } });
    expect(next).toMatchObject({ notebookId: null, follow: "waiting" });
  });
  it("row writes that keep the lesson and surface need no re-read", () => {
    expect(boardRowChangesView(showing, { notebook_id: "nb-1", state_json: { v: 1, beatCursor: 3 } })).toBe(false);
    expect(boardRowChangesView(showing, { notebook_id: "nb-2", state_json: null })).toBe(true);
    expect(boardRowChangesView(null, { notebook_id: "nb-1" })).toBe(true);
  });
});
