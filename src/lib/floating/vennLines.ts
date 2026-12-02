// Venn diagram lines on the Floating Numbers page (NB-27).
//
// A Venn generates ONE line holding every value. The teacher may then split
// the values across more lines. A value is MOVED, never copied: each region
// cell (its cellKey is the link back to the region placeholder) is owned by
// exactly one line of the diagram.

import type { FloatingLine } from "@/lib/lessonnotes/floatingCompile";
import { parseCellKey } from "@/lib/floating/tableGrid";
import {
  VENN_REGIONS,
  VENN_UNIVERSAL_KEY,
  isVennStructure,
  vennNames,
  vennRegionLabel,
} from "@/lib/lessonnotes/assets/vennWorking";

type Grid = { objId: string; cells: string[][]; structureId?: string; structureAttrs?: Record<string, any> };

export const isVennGrid = (grid: { structureId?: string } | null | undefined): boolean =>
  isVennStructure(grid?.structureId);

const vennLineOf = (line: FloatingLine, objId: string): boolean =>
  !!line.table && line.table.objId === objId && line.table.orientation !== "subcell";

export const vennCellValue = (grid: Grid, key: string): string => {
  const at = parseCellKey(key);
  return at ? String(grid.cells?.[at.r]?.[at.c] ?? "").trim() : "";
};

export const vennCellLabel = (grid: Grid, key: string): string => {
  if (key === VENN_UNIVERSAL_KEY) return "ξ";
  const at = parseCellKey(key);
  const region = at ? VENN_REGIONS[at.c] : undefined;
  return region ? vennRegionLabel(region, vennNames(grid.structureAttrs)) : key;
};

/** Every placeable Venn value (non-empty cells) in reading order. */
export const vennValueKeys = (grid: Grid): string[] =>
  (grid.cells?.[0] ?? []).flatMap((v, c) => (String(v ?? "").trim() ? [`0:${c}`] : []));

/** Rebuild a line's chips from the keys it owns (fillers stay parallel). */
const withKeys = (line: FloatingLine, grid: Grid, keys: string[]): FloatingLine => {
  const fillers = keys.map((k) => vennCellValue(grid, k));
  return {
    ...line,
    equation: fillers.join("  "),
    fillers,
    arrangement: fillers.map((_, i) => i),
    fillersSelected: fillers.map(() => false),
    table: { ...line.table!, cellKeys: keys },
  };
};

/** Move one Venn value into `targetLineId`, removing it from whichever line
 *  held it. Returns the same array when nothing changes. */
export const moveVennValue = (
  lines: FloatingLine[],
  grid: Grid,
  key: string,
  targetLineId: string,
): FloatingLine[] => {
  const objId = grid.objId;
  if (!vennCellValue(grid, key)) return lines;
  const target = lines.find((l) => l.lineId === targetLineId);
  if (!target || !vennLineOf(target, objId)) return lines;
  const targetKeys = target.table?.cellKeys ?? [];
  if (targetKeys.includes(key) && lines.every((l) => l === target || !vennLineOf(l, objId) || !(l.table?.cellKeys ?? []).includes(key))) {
    return lines;
  }
  return lines.map((l) => {
    if (!vennLineOf(l, objId)) return l;
    const own = (l.table?.cellKeys ?? []).filter((k) => k !== key);
    if (l.lineId === targetLineId) return withKeys(l, grid, [...own, key]);
    if (own.length === (l.table?.cellKeys ?? []).length) return l;
    return withKeys(l, grid, own);
  });
};

/** Values of the diagram that no line owns yet. */
export const unassignedVennKeys = (lines: FloatingLine[], grid: Grid): string[] => {
  const owned = new Set(lines.filter((l) => vennLineOf(l, grid.objId)).flatMap((l) => l.table?.cellKeys ?? []));
  return vennValueKeys(grid).filter((k) => !owned.has(k));
};

/** Venn lines left empty after moves carry nothing to place: they are not
 *  saved, so the board never shows an empty step. */
export const dropEmptyVennLines = (lines: FloatingLine[]): FloatingLine[] =>
  lines.filter((l) => !(l.table && isVennStructure((l.table.grid as any)?.structureId)
    && l.table.orientation !== "subcell" && !(l.table.cellKeys?.length) && !(l.fillers?.length)));

/** NB-29: a value added to the diagram after its lines were generated (most
 *  often the universal value ξ typed later in the lesson note) is placed on
 *  the diagram's FIRST line, so it appears on the Floating Numbers page and
 *  the Smartboard without regenerating. A value the teacher removed from the
 *  diagram leaves its line. Returns the same array when nothing changes. */
export const adoptNewVennValues = (lines: FloatingLine[], grid: Grid): FloatingLine[] => {
  if (!isVennGrid(grid)) return lines;
  const own = lines.filter((l) => vennLineOf(l, grid.objId));
  if (!own.length) return lines;
  const valid = new Set(vennValueKeys(grid));
  const missing = unassignedVennKeys(lines, grid);
  const stale = own.some((l) => (l.table?.cellKeys ?? []).some((k) => !valid.has(k)));
  if (!missing.length && !stale) return lines;
  const first = own[0];
  return lines.map((l) => {
    if (!vennLineOf(l, grid.objId)) return l;
    const keys = (l.table?.cellKeys ?? []).filter((k) => valid.has(k));
    return withKeys(l, grid, l === first ? [...keys, ...missing] : keys);
  });
};
