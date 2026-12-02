/**
 * Where a Smart Table or Math Builder sits on the writing surface.
 *
 * The writing cursor is never used. If the table is the only content, it
 * sits at the top of the working band (which is already just below any
 * caption or write-up that lives above the band). If there is write-up or
 * solution text inside the band, the table sits on the first row beneath it.
 */
export const tableBoardAnchorRow = (
  bandStart: number,
  writeUpRows: Iterable<number> = [],
): number => {
  const start = Math.max(0, Math.floor(Number.isFinite(bandStart) ? bandStart : 0));
  let last = Number.NaN;
  for (const raw of writeUpRows) {
    if (!Number.isFinite(raw) || raw < start) continue;
    const row = Math.floor(raw);
    if (!Number.isFinite(last) || row > last) last = row;
  }
  return Number.isFinite(last) ? last + 1 : start;
};

type InkTag = { sbOwner?: number; sbNoteLine?: number };

/**
 * NB-29 — rows of write-up that come BEFORE a table in the write-up order:
 * every solved line, note and untagged write-up in the band whose owner is a
 * line earlier than the table's first line. Rows of later lines are ignored,
 * so the table always lands right under the previous line (where the sensor
 * is), never on top of solved steps and never pushed below later work.
 */
export const tableWriteUpRows = (opts: {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ink: Record<number, any[]>;
  owners: Record<number, number>;
  noteRows: Iterable<number>;
  start: number;
  end: number;
  beforeLine: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  hasInk: (row: any) => boolean;
}): number[] => {
  const { ink, owners, start, end, beforeLine, hasInk } = opts;
  const ownerOf = (r: number): number | undefined => {
    const row = (ink[r] ?? []) as InkTag[];
    const tagged = row.find((n) => n && (n.sbOwner !== undefined || n.sbNoteLine !== undefined));
    return tagged?.sbNoteLine ?? tagged?.sbOwner ?? owners[Math.floor(r)];
  };
  const before = (r: number) => {
    const owner = ownerOf(r);
    return owner === undefined || owner < beforeLine;
  };
  const rows = new Set<number>();
  for (const key of Object.keys(ink)) {
    const r = Number(key);
    if (!Number.isFinite(r) || r < start || r > end) continue;
    if (!hasInk(ink[r] ?? [])) continue;
    if (before(r)) rows.add(r);
  }
  for (const r of opts.noteRows) {
    if (r >= start && r <= end && before(r)) rows.add(r);
  }
  return [...rows].sort((a, b) => a - b);
};
