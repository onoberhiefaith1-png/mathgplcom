// NB-18/19: what one ◀ / ▶ press of the Sensor D-pad does on a written line.
// ◀ / ▶ walk the caret one position through the writing (into and out of
// fractions, powers, brackets). ▶ at the very end of the line steps into
// blank space: it adds one space, so "remainder" ▶ "7" reads "remainder 7",
// and every further press adds one more.
import { moveLeft, moveRight, type Cursor, type Row } from "@/lib/smartboard/mathTree";

export type PadHorizontal = { kind: "move"; cursor: Cursor } | { kind: "space" } | { kind: "none" };

const same = (a: Cursor, b: Cursor) => a.index === b.index && a.path.length === b.path.length && a.path.every((p, i) => p === b.path[i]);

export function padHorizontal(row: Row, cursor: Cursor, dir: 1 | -1): PadHorizontal {
  const next = dir > 0 ? moveRight(row, cursor) : moveLeft(row, cursor);
  if (!same(next, cursor)) return { kind: "move", cursor: next };
  // Only the end of the line itself opens blank space — never inside a slot.
  if (dir > 0 && cursor.path.length === 0 && cursor.index >= row.length) return { kind: "space" };
  return { kind: "none" };
}
