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
