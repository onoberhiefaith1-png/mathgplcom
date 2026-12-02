import { getRowAt, insertNode, isPlaceholderOnly, setRowAt, type Cursor, type Node, type Row } from "./mathTree";

/** A mirrored standalone exponent joins the base just left of the cursor. */
function attachFloatingExponent(root: Row, cursor: Cursor, body: Row) {
  const row = getRowAt(root, cursor.path);
  let end = Math.min(cursor.index, row.length);
  while (end > 0) {
    const node = row[end - 1];
    if (node.kind !== "char" || node.ch.trim()) break;
    end--;
  }
  const previous = row[end - 1];
  const withScript = previous?.kind === "subsup" || previous?.kind === "power" || previous?.kind === "sup";
  if (withScript) {
    const slot = previous.kind === "subsup" ? 2 : previous.kind === "power" ? 1 : 0;
    const rows = previous.rows.slice();
    const prior = rows[slot];
    rows[slot] = isPlaceholderOnly(prior) ? body : [...prior, ...body];
    const next = [...row.slice(0, end - 1), { ...previous, rows }, ...row.slice(end)];
    return { root: setRowAt(root, cursor.path, next), cursor };
  }
  if (!previous || (previous.kind === "char" && !/[\p{L}\p{N})\]}]/u.test(previous.ch))) {
    return insertNode(root, cursor, { kind: "sup", rows: [body] }, false);
  }
  let start = end - 1;
  if (previous.kind === "char" && /^\d$/.test(previous.ch)) {
    while (start > 0) {
      const digit = row[start - 1];
      if (digit.kind !== "char" || !/[\d.,]/.test(digit.ch)) break;
      start--;
    }
  }
  const power: Node = { kind: "subsup", rows: [row.slice(start, end), [], body] };
  const next = [...row.slice(0, start), power, ...row.slice(end)];
  return {
    root: setRowAt(root, cursor.path, next),
    cursor: { ...cursor, index: cursor.index - (end - start - 1) },
  };
}

/**
 * Insert a mirrored Floating Number (one or more nodes) at the cursor as ONE
 * unit. Every node is placed side by side first; only then does the cursor
 * move into the first empty container. Descending earlier put the following
 * siblings (e.g. a closing bracket) INSIDE that container.
 */
export const insertMirroredRow = (root: Row, cursor: Cursor, nodes: readonly Node[]): { root: Row; cursor: Cursor } => {
  let r = root;
  let cur = cursor;
  let enter: Cursor | null = null;
  for (const node of nodes) {
    const attachedExponent = node.kind === "subsup" && node.rows[0].length === 0
      && node.rows[1].length === 0 && node.rows[2].length > 0;
    const res = attachedExponent ? attachFloatingExponent(r, cur, node.rows[2]) : insertNode(r, cur, node, false);
    r = res.root;
    if (!enter && node.kind !== "char") {
      const subRows = (node as Extract<Node, { rows: Row[] }>).rows ?? [];
      const emptyAt = subRows.findIndex((sub) => sub.length === 0);
      if (emptyAt >= 0 && subRows.every((sub) => sub.length === 0)) {
        enter = { path: [...res.cursor.path, res.cursor.index - 1, emptyAt], index: 0 };
      }
    }
    cur = res.cursor;
  }
  return { root: r, cursor: enter ?? cur };
};
