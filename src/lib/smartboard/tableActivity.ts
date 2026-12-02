// Table Activity — the Smart Table's second role on the Smartboard.
//
// A highlighted table generated several Floating Number lines. On the
// Smartboard those lines are NOT separate lesson steps: together they are one
// lesson step (the table), and inside it each line is one row (row-oriented)
// or one column (column-oriented) of the grid.
//
// This module is pure: grid + orientation + retention in, mappings and
// completion out. Nothing here knows about React or the board.

import type { ReservoirLine } from "@/lib/smartboard/presentation";
import type { FloatingTableRef } from "@/lib/lessonnotes/floatingCompile";
import { cellKey, generateTableLines, isMathBuilderActivity, parseCellKey } from "@/lib/floating/tableGrid";
import { samePlotPoint, unorderedPlot } from "@/lib/lessonnotes/assets/plotWorking";
import { canonicalLeaves, intervalEndpoint, matchesBestFit } from "@/lib/lessonnotes/assets/statsWorking";
import { categoryKey } from "@/lib/lessonnotes/assets/classificationWorking";
import { cellNumber } from "@/components/lessonnotes/extensions/visuals/smarttable/evaluator";
import { isVennStructure } from "@/lib/lessonnotes/assets/vennWorking";
import { isLongDivisionActivity } from "@/lib/lessonnotes/assets/divisionWorking";

export type TableGrid = NonNullable<FloatingTableRef["grid"]>;

export interface TableGroup {
  objId: string;
  label: string;
  orientation: "row" | "column" | "subcell";
  grid: TableGrid;
  /** Union of every retained (read-only, pre-filled) cell in the table. */
  retained: string[];
  /** Reservoir line indices owned by this table, in order. */
  memberLineIdxs: number[];
  /** Subcell set: cellKey -> the reservoir line holding THAT cell's own
   *  calculation. Kept apart from the Row/Column members so neither set
   *  ever replaces or leaks into the other. */
  subcellLineIdxs: Record<string, number>;
  /** 1-based position of this table among the solution's tables, in document
   *  order. THE branch identity: tables are `T{n}` and matrices are `M{n}`.
   *  Children are numbered inside the branch (`T1.1`, `M1.1`, …). */
  tableIndex: number;
  branchPrefix: "T" | "M";
  /** Saved cell membership for Venn and long division (lineIdx -> cellKeys). */
  memberCellKeys?: Record<number, string[]>;
}



/** Per-table student entries: cellKey -> raw text. */
export type TableEntries = Record<string, string>;

const normalise = (raw: string): string =>
  String(raw ?? "")
    .replace(/\s+/g, "")
    .replace(/[−–—]/g, "-")
    .replace(/[×✕]/g, "*")
    .replace(/[÷]/g, "/")
    .toLowerCase();

/** Collapse consecutive reservoir lines that came from the same table into
 *  one lesson step. Non-table lines are left untouched.
 *
 *  Smart Structures behave identically: their retained structural cells
 *  (bracket gutters, minus columns, dividers) are merged into `retained` so
 *  the student never types into the teacher's drawing. */
export const buildTableGroups = (lines: ReservoirLine[]): TableGroup[] => {
  const out: TableGroup[] = [];
  const byObj = new Map<string, TableGroup>();
  let tableNo = 0;
  let matrixNo = 0;
  lines.forEach((line, idx) => {
    const t = line?.table;
    if (!t?.objId || !t.grid) return;
    const structural = Array.isArray((t.grid as any).staticCells)
      ? ((t.grid as any).staticCells as string[])
      : [];
    // ONE BRANCH PER TABLE: membership is keyed by objId, not adjacency, so a
    // table whose lines are non-contiguous (or highlighted twice) can never
    // split into two branches or claim two T numbers.
    const isSub = t.orientation === "subcell";
    const existing = byObj.get(t.objId);
    if (existing) {
      if (isSub) {
        for (const k of t.cellKeys ?? []) existing.subcellLineIdxs[k] = idx;
        return;
      }
      existing.memberLineIdxs.push(idx);
      if (existing.memberCellKeys) existing.memberCellKeys[idx] = [...(t.cellKeys ?? [])];
      for (const k of [...(t.retained ?? []), ...structural]) {
        if (!existing.retained.includes(k)) existing.retained.push(k);
      }
      return;
    }
    const branchPrefix: TableGroup["branchPrefix"] = (t.grid as any).isMatrix ? "M" : "T";
    const branchNo = branchPrefix === "M" ? ++matrixNo : ++tableNo;
    const group: TableGroup = {
      objId: t.objId,
      label: t.label || t.grid.label || "Table",
      orientation: t.orientation === "column" ? "column" : "row",
      grid: t.grid,
      retained: Array.from(new Set([...(t.retained ?? []), ...structural])),
      memberLineIdxs: isSub ? [] : [idx],
      subcellLineIdxs: isSub ? Object.fromEntries((t.cellKeys ?? []).map((k) => [k, idx])) : {},
      tableIndex: branchNo,
      branchPrefix,
    };
    if (isVennStructure(t.grid.structureId) || isLongDivisionActivity(t.grid.structureId, t.grid.structureAttrs)) {
      group.memberCellKeys = isSub ? {} : { [idx]: [...(t.cellKeys ?? [])] };
    }
    byObj.set(t.objId, group);
    out.push(group);
  });
  return out;
};



export const groupForLine = (
  groups: TableGroup[],
  lineIdx: number,
): TableGroup | null =>
  groups.find((g) => g.memberLineIdxs.includes(lineIdx) || isSubcellLine(g, lineIdx)) ?? null;

export const isSubcellLine = (group: TableGroup, lineIdx: number): boolean =>
  Object.values(group.subcellLineIdxs ?? {}).includes(lineIdx);

/** The Subcell line owned by one cell (Advance mode, above the blue line). */
export const subcellLineForCell = (group: TableGroup, key: string): number | null =>
  group.subcellLineIdxs?.[key] ?? null;

/** First lesson-step line index of the group (the step's identity). */
export const groupAnchor = (group: TableGroup): number =>
  group.memberLineIdxs[0] ?? Math.min(...Object.values(group.subcellLineIdxs ?? {}), Number.MAX_SAFE_INTEGER);

/** Row (row-oriented) or column (column-oriented) index a member line owns. */
export const trackOf = (group: TableGroup, lineIdx: number): number | null => {
  const pos = group.memberLineIdxs.indexOf(lineIdx);
  if (pos < 0) return null;
  return pos;
};

/** Generated lines for this group, in the same order as memberLineIdxs. */
const generatedLinesFor = (group: TableGroup) =>
  generateTableLines(group.grid, group.orientation === "column" ? "column" : "row");

/** Lines saved before cell keys existed fall back to the grid orientation. */
const hasSavedMembership = (group: TableGroup): boolean =>
  !!group.memberCellKeys && Object.values(group.memberCellKeys).some((keys) => keys.length > 0);

/** Every cell the given member line owns, in reading order. */
export const cellKeysForLine = (group: TableGroup, lineIdx: number): string[] => {
  const track = trackOf(group, lineIdx);
  if (track === null) return [];
  if (hasSavedMembership(group)) return group.memberCellKeys![lineIdx] ?? [];
  const generated = generatedLinesFor(group)[track];
  if (generated?.cellKeys?.length) return generated.cellKeys;
  const { rows, cols } = group.grid;
  return group.orientation === "row"
    ? Array.from({ length: cols }, (_, c) => cellKey(track, c))
    : Array.from({ length: rows }, (_, r) => cellKey(r, track));
};

/** Which member line a clicked cell belongs to (orientation-aware). */
export const lineIdxForCell = (group: TableGroup, key: string): number | null => {
  const pos = parseCellKey(key);
  if (!pos) return null;
  if (hasSavedMembership(group)) {
    const owner = group.memberLineIdxs.find((idx) => (group.memberCellKeys?.[idx] ?? []).includes(key));
    return owner ?? null;
  }
  const generated = generatedLinesFor(group);
  const found = generated.findIndex((line) => line.cellKeys.some((cell) => {
    const at = parseCellKey(cell);
    if (!at) return false;
    return group.orientation === "column" ? at.c === pos.c : at.r === pos.r;
  }));
  if (found >= 0) return group.memberLineIdxs[found] ?? null;
  const track = group.orientation === "row" ? pos.r : pos.c;
  return group.memberLineIdxs[track] ?? null;
};

export const isRetained = (group: TableGroup, key: string): boolean =>
  group.retained.includes(key);

/** Cells the student must supply for this line. */
export const editableCellsForLine = (group: TableGroup, lineIdx: number): string[] =>
  cellKeysForLine(group, lineIdx).filter((k) => !isRetained(group, k));

export const expectedCellValue = (group: TableGroup, key: string): string => {
  const pos = parseCellKey(key);
  if (!pos) return "";
  return String(group.grid.cells?.[pos.r]?.[pos.c] ?? "");
};

/** Cells the student must actually fill — empty padding places are omitted. */
export const requiredCellKeysForLine = (group: TableGroup, lineIdx: number): string[] =>
  cellKeysForLine(group, lineIdx).filter((key) => expectedCellValue(group, key).trim().length > 0);

/** The correct floating-number group for this line: the teacher's non-empty
 *  values, in place order. Empty padded places are never turned into a 0
 *  and cannot leak in from a neighbouring line. */
export const expectedTokensForLine = (group: TableGroup, lineIdx: number): string[] =>
  requiredCellKeysForLine(group, lineIdx).map((key) => expectedCellValue(group, key).trim());

/** Prefer the grid's own tokens for a Math Builder line so a stale or
 *  off-by-one saved capture (for example 0 1 1 1 0 instead of 1 0 1 1)
 *  cannot reach the board or the evaluation panel. */
export const chipsForTableLine = (
  group: TableGroup | null | undefined,
  lineIdx: number,
  fallback: string[] = [],
): string[] => {
  if (!group || !isMathBuilderActivity(group.grid)) return fallback;
  if (isLongDivisionActivity(group.grid.structureId, group.grid.structureAttrs)) {
    const tokens = editableCellsForLine(group, lineIdx).map((key) => expectedCellValue(group, key).trim()).filter(Boolean);
    // The teacher's shuffle is safe when it contains exactly this set of values.
    const sorted = [...tokens].sort();
    return fallback.length === tokens.length && [...fallback].sort().every((v, i) => v === sorted[i])
      ? fallback : tokens;
  }
  const tokens = expectedTokensForLine(group, lineIdx);
  return tokens.length ? tokens : fallback;
};

function matchesUnorderedEntry(
  group: TableGroup,
  entries: TableEntries,
  key: string,
  matches: (entry: string, target: string) => boolean,
): boolean {
  const retained = new Set(group.retained ?? []);
  const available = group.grid.cells.flatMap((row, i) => !retained.has(i + ":0") && row[0] ? [row[0]] : []);
  for (let i = 0; i < group.grid.rows; i++) {
    const cell = i + ":0";
    if (retained.has(cell)) continue;
    const match = available.findIndex((target) => matches(String(entries[cell] ?? ""), target));
    if (cell === key) return match >= 0;
    if (match >= 0) available.splice(match, 1);
  }
  return false;
}

/** A cell is satisfied when its entry matches the teacher's grid value,
 *  either textually or numerically (so "3+4" counts for "7"). */
export const isCellCorrect = (
  group: TableGroup,
  entries: TableEntries,
  key: string,
): boolean => {
  const expected = expectedCellValue(group, key).trim();
  const given = String(entries[key] ?? "").trim();
  // An empty padded place is correct when left blank; a required cell is not.
  if (!given) return !expected;
  if (!expected) return true; // blank teacher cell — any answer accepted
  const attrs = group.grid.structureAttrs;
  if (group.grid.structureId === "builderplot") {
    const retained = new Set(group.retained ?? []);
    if (attrs?.mathBuilder === "bestFitLine") {
      const targets = group.grid.cells.map((row) => row[0]);
      const placed = targets.map((target, i) => retained.has(i + ":0") ? target : String(entries[i + ":0"] ?? ""));
      return matchesBestFit(placed, targets, Number(attrs.tolerance));
    }
    if (!unorderedPlot(attrs?.mathBuilder) || retained.has(key)) return samePlotPoint(given, expected);
    return matchesUnorderedEntry(group, entries, key, samePlotPoint);
  }
  if (group.grid.structureId === "builderclassification") {
    const categories = Array.isArray(attrs?.groups) ? attrs.groups.map(String) : [];
    return categoryKey(given, categories) === expected;
  }
  if (group.grid.structureId === "builderstats") {
    if (attrs?.mathBuilder === "stemLeaf") {
      const leaves = canonicalLeaves(given);
      return leaves !== null && leaves === canonicalLeaves(expected);
    }
    if (attrs?.mathBuilder === "numberLine" && !attrs.interval && !group.retained?.includes(key)) {
      return matchesUnorderedEntry(group, entries, key, (entry, target) => {
        const value = cellNumber(entry);
        return value !== null && Math.abs(value - Number(target)) < 1e-9;
      });
    }
    if (attrs?.mathBuilder === "numberLine" && attrs.interval) {
      const entry = intervalEndpoint(given);
      const target = intervalEndpoint(expected);
      return !!entry && !!target && entry.number === target.number && entry.closed === target.closed
        && (/^[[(]/.test(given) === /^[[(]/.test(expected));
    }
  }
  if (group.grid.structureId === "buildermapping") return given === expected;
  const radix = Number(attrs?.radix);
  if ((group.grid.structureId === "buildervertical" || group.grid.structureId === "builderdivision") && Number.isInteger(radix) && radix >= 2 && radix <= 36 && radix !== 10) {
    const isNumeral = (value: string): boolean => /^[0-9a-z]+$/i.test(value) &&
      [...value].every((symbol) => parseInt(symbol, 36) < radix);
    const canonical = (value: string) => value.toUpperCase().replace(/^0+(?=.)/, "");
    return isNumeral(given) && isNumeral(expected) && canonical(given) === canonical(expected);
  }
  if (normalise(given) === normalise(expected)) return true;
  if ((attrs?.mathBuilder === "syntheticDivision" || attrs?.mathBuilder === "polynomialLongDivision") && /^-?\d+$/.test(expected)) {
    const entered = given.replace(/^−/, "-");
    if (/^-?\d+$/.test(entered)) return BigInt(entered) === BigInt(expected);
    if (!Number.isSafeInteger(Number(expected))) return false;
  }
  const a = cellNumber(given);
  const b = cellNumber(expected);
  return a !== null && b !== null && Math.abs(a - b) < 1e-9;
};

export const isLineComplete = (
  group: TableGroup,
  entries: TableEntries,
  lineIdx: number,
): boolean => {
  const cells = editableCellsForLine(group, lineIdx).filter((k) =>
    expectedCellValue(group, k).trim().length > 0,
  );
  if (cells.length === 0) return false;
  return cells.every((k) => isCellCorrect(group, entries, k));
};

export const isGroupComplete = (group: TableGroup, entries: TableEntries): boolean =>
  group.memberLineIdxs.every((idx) => isLineComplete(group, entries, idx));

/** First cell of the line still waiting for the student. */
export const firstOpenCell = (
  group: TableGroup,
  entries: TableEntries,
  lineIdx: number,
): string | null =>
  requiredCellKeysForLine(group, lineIdx).find(
    (k) => !isRetained(group, k) && !String(entries[k] ?? "").trim(),
  ) ?? editableCellsForLine(group, lineIdx).find(
    (k) => !String(entries[k] ?? "").trim(),
  ) ?? requiredCellKeysForLine(group, lineIdx)[0]
    ?? editableCellsForLine(group, lineIdx)[0] ?? null;

/** Next member line still incomplete (used for auto-advance). */
export const nextOpenLine = (
  group: TableGroup,
  entries: TableEntries,
  afterLineIdx: number,
): number | null => {
  const pos = group.memberLineIdxs.indexOf(afterLineIdx);
  for (let i = pos + 1; i < group.memberLineIdxs.length; i++) {
    const idx = group.memberLineIdxs[i];
    if (!isLineComplete(group, entries, idx)) return idx;
  }
  for (const idx of group.memberLineIdxs) {
    if (!isLineComplete(group, entries, idx)) return idx;
  }
  return null;
};

/** "Row 3" / "Column 2" — the orientation-aware assessment label. */
export const trackLabel = (group: TableGroup, lineIdx: number): string => {
  const pos = cellKeysForLine(group, lineIdx).map(parseCellKey).find(Boolean);
  const track = pos
    ? (group.orientation === "column" ? pos.c : pos.r)
    : trackOf(group, lineIdx);
  if (track === null || track === undefined) return group.orientation === "row" ? "Row" : "Column";
  if (group.orientation === "column") {
    const header = group.grid.headers?.[track]?.trim();
    return header ? `Column ${track + 1} — ${header}` : `Column ${track + 1}`;
  }
  return `Row ${track + 1}`;
};

/* ── HIDDEN VALIDATION STATE ──────────────────────────────────────────────
   The Smartboard is an input surface only: it must never show ticks, crosses,
   marks or scores. The same validation logic still runs, but silently — its
   output is this snapshot, consumed by the Reasoning / Assessment layer,
   which is the only place feedback may appear. */

export interface TableCellStatus {
  key: string;
  expected: string;
  given: string;
  status: "correct" | "incorrect" | "empty" | "retained";
}

export interface TableTrackStatus {
  lineIdx: number;
  label: string;
  complete: boolean;
  cells: TableCellStatus[];
}

export interface TableValidation {
  objId: string;
  label: string;
  orientation: "row" | "column" | "subcell";
  isMatrix?: boolean;
  matrixBrackets?: { left: string; right: string };
  /** Grid shape, so the Evaluation panel can draw the real table instead of
   *  flattening cells into a text line. */
  rows: number;
  cols: number;
  headers: string[];
  tracks: TableTrackStatus[];
  activeTrack: TableTrackStatus | null;
  /** Set when a Calculation Subcell is the active input: Evaluation shows
   *  this ONE expected line instead of the table. */
  subcellLine?: { key: string; expected: string; student: string } | null;
  groupComplete: boolean;
}


export const tableValidation = (
  group: TableGroup,
  entries: TableEntries,
  activeLineIdx: number,
): TableValidation => {
  const tracks: TableTrackStatus[] = group.memberLineIdxs.map((lineIdx) => ({
    lineIdx,
    label: trackLabel(group, lineIdx),
    complete: isLineComplete(group, entries, lineIdx),
    cells: cellKeysForLine(group, lineIdx)
      .filter((key) => isRetained(group, key) || expectedCellValue(group, key).trim() || String(entries[key] ?? "").trim())
      .map((key) => {
      const expected = expectedCellValue(group, key);
      const given = String(entries[key] ?? "");
      const status: TableCellStatus["status"] = isRetained(group, key)
        ? "retained"
        : !given.trim()
          ? "empty"
          : isCellCorrect(group, entries, key)
            ? "correct"
            : "incorrect";
      return { key, expected, given, status };
    }),
  }));
  return {
    objId: group.objId,
    label: group.label,
    orientation: group.orientation,
    isMatrix: !!(group.grid as any).isMatrix,
    matrixBrackets: (group.grid as any).matrixBrackets,
    rows: group.grid.rows,
    cols: group.grid.cols,
    headers: (group.grid.headers ?? []).map((h) => String(h ?? "")),
    tracks,

    activeTrack: tracks.find((t) => t.lineIdx === activeLineIdx) ?? null,
    groupComplete: isGroupComplete(group, entries),
  };
};


/* ── LESSON STEPS ─────────────────────────────────────────────────────────
   The lesson numbering NEVER counts table rows. A table group is exactly one
   lesson step (its anchor line); every other reservoir line is one step.
   The T-series (T1, T2 …) lives inside the table and is independent. */

export interface LessonStep {
  /** Underlying reservoir line index this step lands on. */
  lineIdx: number;
  /** The table group owning this step, when it is a table. */
  group: TableGroup | null;
}

export const lessonSteps = (
  lineCount: number,
  groups: TableGroup[],
): LessonStep[] => {
  const steps: LessonStep[] = [];
  const skip = new Set<number>();
  for (const g of groups) {
    for (const idx of g.memberLineIdxs) skip.add(idx);
    for (const idx of Object.values(g.subcellLineIdxs ?? {})) skip.add(idx);
  }
  for (let i = 0; i < lineCount; i++) {
    const owner = groups.find((g) => groupAnchor(g) === i);
    if (owner) { steps.push({ lineIdx: i, group: owner }); continue; }
    if (skip.has(i)) continue; // member line — folded into its table's step
    steps.push({ lineIdx: i, group: null });
  }
  return steps;
};

/** Step index owning a given reservoir line (table members map to the table). */
export const stepIdxForLine = (steps: LessonStep[], lineIdx: number): number => {
  const direct = steps.findIndex((s) => s.lineIdx === lineIdx);
  if (direct >= 0) return direct;
  const owner = steps.findIndex((s) => s.group && (s.group.memberLineIdxs.includes(lineIdx) || isSubcellLine(s.group, lineIdx)));
  return owner >= 0 ? owner : 0;
};

export const branchTagFor = (group: TableGroup): string => `${group.branchPrefix}${group.tableIndex}`;

/** Main-path tag of a step: `L{n}` for an equation step (L numbers count ONLY
 *  non-branch steps, so a table/matrix never consumes one) and `T{k}`/`M{k}` for a branch. */
export const mainTagForStep = (steps: LessonStep[], stepIdx: number): string => {
  let l = 0;
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    if (!s.group) l += 1;
    if (i === stepIdx) return s.group ? branchTagFor(s.group) : `L${l}`;
  }
  return "";
};

/** The first MAIN-PATH step after a table branch — the single authority for
 *  branch exit (`T1 → L4`, `T2 → L6`). Null when the table ends the solution. */
export const nextMainStepAfter = (
  steps: LessonStep[],
  group: TableGroup,
): LessonStep | null => {
  const at = steps.findIndex((s) => s.group?.objId === group.objId);
  if (at < 0) return null;
  for (let i = at + 1; i < steps.length; i++) {
    const s = steps[i];
    if (!s.group || s.group.objId !== group.objId) return s;
  }
  return null;
};

/** Branch series for a table/matrix: one child per member line, numbered INSIDE
 *  the branch only — `T{k}.1 …` or `M{k}.1 …`. Never lesson-wide. */
export const tSeriesFor = (group: TableGroup): { label: string; lineIdx: number }[] =>
  group.memberLineIdxs.map((lineIdx, i) => ({
    label: `${branchTagFor(group)}.${i + 1}`,
    lineIdx,
  }));

/** THE tag authority. A branch child is `T{k}.{i}`/`M{k}.{i}`, a branch node is `T{k}`/`M{k}`,
 *  every other step is `L{n}`. Nothing else may derive a tag. */
export const tagForLine = (
  steps: LessonStep[],
  groups: TableGroup[],
  lineIdx: number,
): string => {
  const owner = groupForLine(groups, lineIdx);
  if (owner) {
    const pos = owner.memberLineIdxs.indexOf(lineIdx);
    if (pos >= 0) return `${branchTagFor(owner)}.${pos + 1}`;
  }
  return mainTagForStep(steps, stepIdxForLine(steps, lineIdx));
};



/** Clear = drop every student-entered value; retained content is preserved
 *  (retained cells never live in `entries` — they come from the grid). */
export const clearEntries = (_group: TableGroup, _entries: TableEntries): TableEntries => ({});

/** Expected/student line for the active Subcell (`sub:r:c` sensor key), read
 *  from the SAME stored table. Null when the sensor is a normal cell. */
export function subcellEvalLine(
  group: { grid: unknown },
  entries: Record<string, string>,
  sensorKey: string | null | undefined,
): { key: string; expected: string; student: string } | null {
  if (!sensorKey || !sensorKey.startsWith("sub:")) return null;
  const key = sensorKey.slice(4);
  const subs = ((group.grid as { subcells?: Record<string, { expr?: string }> })?.subcells ?? {});
  const expected = String(subs[key]?.expr ?? "").trim();
  if (!expected) return null;
  return { key, expected, student: String(entries[sensorKey] ?? "") };
}
