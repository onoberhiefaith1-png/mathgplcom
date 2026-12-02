// Table Activity Stage — the Smart Table as a FIRST-CLASS Smartboard object.
//
// It is not a dialog, modal, popup or overlay: it is another object on the
// writing surface, occupying its own lesson line in the lesson flow. Its
// measured height is reported upward (onMeasure) so every row underneath is
// pushed down — the table never covers other lesson content.
//
// Two display states:
//   • Collapsed — "▶ <label>" only, one lesson line tall.
//   • Expanded  — "▼ <label>" plus the teacher's original grid, live and
//                 editable (calculator, Σ, expressions). Retained cells
//                 arrive filled and read-only.
//
// The board remains VISUALLY NEUTRAL: no ticks, no crosses, no marking, no
// score. Only the active row/column is highlighted, and that is navigation,
// not feedback. Correctness lives in the hidden validation state the board
// derives and hands to the Reasoning engine.
//
// A single tools icon always sits underneath the table. The controls
// (Collapse, ΣR, ΣC, Clear, Graph, …) stay hidden until the teacher
// opens them, and hide again when the icon is clicked a second time.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Table2, ChevronDown, ChevronRight, Sigma, Eraser, EyeOff, Maximize2, Minimize2, LineChart, SlidersHorizontal } from "lucide-react";
import {
  cellKeysForLine,
  editableCellsForLine,
  isRetained,
  lineIdxForCell,
  subcellLineForCell,
  trackOf,
  expectedCellValue,
  type TableEntries,
  type TableGroup,
} from "@/lib/smartboard/tableActivity";
import { cellKey, isMathBuilderActivity, parseCellKey } from "@/lib/floating/tableGrid";
import { isLongDivisionActivity } from "@/lib/lessonnotes/assets/divisionWorking";
import { MathBuilderBoard } from "@/components/smartboard/MathBuilderBoard";
import { cellNumber, formatNumber, tryEvaluate } from "@/components/lessonnotes/extensions/visuals/smarttable/evaluator";
import { StructureStage, canRenderStructure } from "@/components/structures/StructureStage";
import { SolutionObjectView } from "@/components/lessonnotes/SolutionObjectView";
import { renderMathInline } from "@/lib/notebook/mathRender";
import { MathCellEditor } from "@/components/math/MathCellEditor";
import { useBoardNativeKeyboard } from "@/hooks/useBoardNativeKeyboard";
import { boardFontSize, boardHairline, boardInkText } from "@/lib/smartboard/boardText";
import { fitColumnWeights } from "@/lib/smartboard/tableColumnWeights";
import { AxisPicker } from "@/components/lessonnotes/math-tools/TableGraphControls";
import { TableGraphScreen } from "@/components/lessonnotes/math-tools/TableGraphScreen";
import {
  GRAPH_PLOT_ENTRY_KEY,
  normalizeConnect,
  normalizeGraphAxes,
  normalizeGraphPlot,
  normalizeExpectedLines,
  normalizeGraphScore,
  type GraphPlot,
} from "@/lib/lessonnotes/tableGraph";


interface Props {
  insertion?: { key: string; nonce: number; source: string } | null;
  group: TableGroup;
  activeLineIdx: number;
  entries: TableEntries;
  sensorCell: string | null;
  /** Expanded (true) or collapsed (false). */
  open: boolean;
  dark?: boolean;
  editable?: boolean;
  /** Teacher-only object controls. */
  canDelete?: boolean;
  /** PresentationView `role === "teacher"`. Used for teacher-only graph Evaluate. */
  isTeacher?: boolean;
  onOpenChange: (open: boolean) => void;
  onActivateLine: (lineIdx: number) => void;
  onSensorCell: (key: string | null) => void;
  onEntry: (key: string, value: string) => void;
  onDelete?: () => void;
  /** Clear every student-entered value; retained content stays. */
  onClear?: () => void;
  /** Object height in px, so the board can push the rows below down. */
  onMeasure?: (height: number) => void;
  /** Game only: a small badge (coin / tick) drawn in a calculated Subcell. */
  subcellBadge?: (key: string) => ReactNode;
  /** Game only: the same coin shown in an empty answer cell. */
  emptyCellBadge?: (key: string) => ReactNode;
  /** Game only: Subcells whose working is still locked inside a Vault. */
  vaultedSubcells?: Set<string>;
  /** Game only: the student opened this Subcell's Vault. */
  onOpenVault?: (key: string) => void;
  /** Game only: preserve the Lesson Note's table dimensions and treatment. */
  lessonNoteFidelity?: boolean;
  /** Current Game: fill the normal paper and keep all working in page flow. */
  fitToSurface?: boolean;
  /** Game focus only: controls inserted after Advance in the table action row. */
  afterAdvanceControls?: ReactNode;
  /** Match the ink belonging to the enlarged physical writing surface. */
  inkColor?: string;
  /** Cells whose value already matches. Marked for rewards only; the text
   *  always keeps the chosen writing ink. */
  correctKeys?: ReadonlySet<string>;
  /** Size the table's text, padding and borders as em of the board's writing
   *  size (`--sb-font-px`). Default: on for the Smartboard (everything that is
   *  not lesson-note fidelity). The Game passes true to match its writing
   *  text while keeping the lesson note's authored proportions. */
  boardScaled?: boolean;
}

const TableActivityStage = ({
  group,
  insertion,
  activeLineIdx,
  entries,
  sensorCell,
  open,
  dark,
  editable = true,
  canDelete = false,
  isTeacher = false,
  onOpenChange,
  onActivateLine,
  onSensorCell,
  onEntry,
  onDelete,
  onClear,
  onMeasure,
  subcellBadge,
  emptyCellBadge,
  vaultedSubcells,
  onOpenVault,
  lessonNoteFidelity = false,
  fitToSurface = false,
  afterAdvanceControls,
  inkColor,
  correctKeys,
  boardScaled: boardScaledProp,
}: Props) => {
  const ink = inkColor ?? (dark ? "rgba(245,245,240,0.94)" : "#1a2230");
  // Writing never changes colour when it is correct: completion shows on the coin.
  const colorFor = (_key: string) => ink;
  const savedStyle = group.grid.style;
  const border = savedStyle?.showGridlines === false
    ? "transparent"
    : lessonNoteFidelity && savedStyle?.borderColor
      ? savedStyle.borderColor
      : dark ? "rgba(245,245,240,0.38)" : "rgba(26,34,48,0.45)";
  const borderWidth = lessonNoteFidelity ? Math.max(0, savedStyle?.borderWidth ?? 1) : 1;
  const cellPadX = lessonNoteFidelity ? Math.max(0, savedStyle?.cellPadX ?? 10) : 12;
  const cellPadY = lessonNoteFidelity ? Math.max(0, savedStyle?.cellPadY ?? 8) : 6;
  const tableTextSize = lessonNoteFidelity ? Math.max(9, savedStyle?.textSize ?? 15) : 16;
  // Inside the Game surface the columns share the width the way the Lesson
  // Note / Academia table sizes them: authored width (72px floor), widened
  // only for what is visibly shown. Weighing by the LaTeX source length made
  // `x` a sliver next to `x - \bar{x}` and `(x - \bar{x})²`.
  const columnWeights = fitColumnWeights(group.grid as any, { textSize: tableTextSize, padX: cellPadX });
  const totalColumnWeight = columnWeights.reduce((sum, width) => sum + width, 0);
  /** One writing band. A row with Calculation Subcells is drawn as two bands
   *  (working above the blue line, answer below); both get this same height so
   *  neither looks like a thin, untypeable row. */
  const bandMinHeight = Math.ceil(Math.max(tableTextSize * 1.9, tableTextSize * 1.5 + cellPadY * 2));
  // BOARD-SCALED TABLE (NB-28): on the Smartboard the table's text is the
  // board's own writing size and every padding, border and band is em of it,
  // so the table follows the board zoom exactly. Lesson-note fidelity (Game
  // surface) keeps the authored pixel look.
  const boardScaled = boardScaledProp ?? !lessonNoteFidelity;
  // The authored table's own text size is the em the saved pads/widths are
  // measured against, so its proportions survive at the board's text size.
  const emBase = lessonNoteFidelity ? Math.max(9, tableTextSize) : 16;
  const padCss = boardScaled ? `${cellPadY / emBase}em ${cellPadX / emBase}em` : `${cellPadY}px ${cellPadX}px`;
  const borderPx = boardScaled ? boardHairline(0.04) : `${borderWidth}px`;
  const bandEm = Math.max(1.9, 1.5 + (cellPadY * 2) / emBase);
  const bandMin = (measuredPx = 0): number | string =>
    boardScaled ? `max(${Math.ceil(measuredPx)}px, ${bandEm}em)` : Math.max(measuredPx, bandMinHeight);
  
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [subcellRowHeights, setSubcellRowHeights] = useState<Record<number, number>>({});

  // Toolbar auto-hide / auto-show — 5s classroom window.

  const headers = group.grid.headers ?? [];
  const teacherAxes = normalizeGraphAxes(group.grid.graphAxes ?? group.grid.graphPlot, headers.length);
  const savedPlot = normalizeGraphPlot(
    (() => {
      const raw = entries[GRAPH_PLOT_ENTRY_KEY];
      if (!raw) return group.grid.graphPlot;
      try { return JSON.parse(raw); } catch { return group.grid.graphPlot; }
    })(),
    headers.length,
  );
  const [toolsOpen, setToolsOpen] = useState(false);
  const [graphPicker, setGraphPicker] = useState(false);
  const [graphOpen, setGraphOpen] = useState(false);
  /** Close only hides the overlay. Board entries, scroll, axes and the
   *  open table stay as they were — no reload and no navigation. */
  const closeGraph = useCallback(() => setGraphOpen(false), []);
  const [graphX, setGraphX] = useState<number | null>(teacherAxes?.xCol ?? savedPlot?.xCol ?? null);
  const [graphY, setGraphY] = useState<number | null>(teacherAxes?.yCol ?? savedPlot?.yCol ?? null);
  // Pre-fill with the teacher's choice whenever the table's saved axes change.
  useEffect(() => {
    if (!teacherAxes) return;
    setGraphX((cur) => cur ?? teacherAxes.xCol);
    setGraphY((cur) => cur ?? teacherAxes.yCol);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teacherAxes?.xCol, teacherAxes?.yCol]);

  const activeCells = useMemo(
    () => new Set(cellKeysForLine(group, activeLineIdx)),
    [group, activeLineIdx],
  );

  // Report the object's real height so rows below travel down / back up.
  // The callback is held in a ref: parents pass an inline arrow, and using it
  // directly as an effect dep re-subscribes every render → measure → setState
  // → render loop ("Maximum update depth exceeded").
  const measureRef = useRef(onMeasure);
  measureRef.current = onMeasure;
  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const report = () => measureRef.current?.(el.getBoundingClientRect().height);
    report();
    const ro = new ResizeObserver(report);
    ro.observe(el);
    return () => { ro.disconnect(); measureRef.current?.(0); };
  }, [open]);

  // ── Advance / Calculation Subcells ────────────────────────────────────
  const subcells = ((group.grid as any).subcells ?? {}) as Record<string, { expr: string }>;
  const hasSubs = Object.keys(subcells).length > 0;
  const [advOn, setAdvOn] = useState<boolean>((group.grid as any).advanced !== false);
  // A Calculation Subcell row has one shared working baseline. Measure the
  // natural working content in every cell, then give the whole row the height
  // of its tallest member. This keeps every blue divider perfectly straight
  // while still allowing an explicitly multiline calculation to deepen the
  // complete row.
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host || !open || !advOn) {
      setSubcellRowHeights({});
      return;
    }
    const measure = () => {
      const next: Record<number, number> = {};
      const content = host.querySelectorAll<HTMLElement>("[data-subcell-working-content]");
      content.forEach((element) => {
        const row = Number(element.dataset.subcellWorkingContent);
        if (!Number.isInteger(row)) return;
        const height = Math.ceil(Math.max(element.scrollHeight, element.getBoundingClientRect().height));
        next[row] = Math.max(next[row] ?? 0, height);
      });
      setSubcellRowHeights((current) => {
        const currentKeys = Object.keys(current);
        const nextKeys = Object.keys(next);
        if (currentKeys.length === nextKeys.length
          && nextKeys.every((key) => current[Number(key)] === next[Number(key)])) return current;
        return next;
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    host.querySelectorAll<HTMLElement>("[data-subcell-working-content]").forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [open, advOn, group.objId, group.grid.rows, group.grid.cols, entries]);
  /** The one active Calculation Workspace (`r:c`). The board's sensor owns it:
   *  a sensor key of `sub:r:c` routes every floating-number tap into that
   *  Subcell instead of the normal answer cell below the blue line. */
  const subKey = (k: string) => `sub:${k}`;
  const noNativeKb = useBoardNativeKeyboard();
  const activeSub = advOn && sensorCell?.startsWith("sub:") ? sensorCell.slice(4) : null;
  const setActiveSub = (k: string | null) => onSensorCell(k ? subKey(k) : null);
  /** Calculate: works out the active Subcell, KEEPS its expression, and writes
   *  the answer into the normal cell underneath. */
  const calculateSubcell = (key: string) => {
    if (!editable || isRetained(group, key) || vaultedSubcells?.has(key)) return;
    const raw = String(entries[subKey(key)] ?? "").trim();
    if (!raw) return;
    const solved = tryEvaluate(raw.startsWith("=") ? raw : `=${raw}`);
    // Blur and double-click can request the same result: keep one Undo step.
    if (solved !== null && String(entries[key] ?? "") !== solved) onEntry(key, solved);
  };
  const calculateActive = () => { if (activeSub) calculateSubcell(activeSub); };

  /** The cell currently being typed into, with its live draft. */
  const [subPoint, setSubPoint] = useState<{ x: number; y: number } | null>(null);
  const [edit, setEdit] = useState<{ key: string; point: { x: number; y: number } | null } | null>(null);

  // The board's sensor owns which cell is being edited: opening a cell from
  // the board (or Tab/Enter walking to the next one) starts its editor.
  useEffect(() => {
    if (!open || !editable || !sensorCell || sensorCell.startsWith("sub:")) { setEdit(null); return; }
    if (isRetained(group, sensorCell)) { setEdit(null); return; }
    setEdit((prev) => (prev && prev.key === sensorCell
      ? prev
      : { key: sensorCell, point: null }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editable, sensorCell, group, insertion?.nonce]);

  // Math Builder boards have no MathCellEditor, so a floating-number chip
  // insertion must write the value into the sensor cell here.
  const lastMathInsertion = useRef<number | null>(null);
  useEffect(() => {
    if (!open || !editable || !insertion || lastMathInsertion.current === insertion.nonce) return;
    if (!isMathBuilderActivity(group.grid)) return;
    if (!insertion.key || isRetained(group, insertion.key)) return;
    lastMathInsertion.current = insertion.nonce;
    onEntry(insertion.key, String(insertion.source ?? "").trim());
  }, [open, editable, insertion?.nonce, insertion?.key, insertion?.source, group, onEntry]);

  /** Sum a row or a column into its first empty editable cell.
   *  Both directions are always offered — the table's own orientation only
   *  decides marking, never which totals a teacher may build. */
  const sumTrack = (dir: "row" | "col") => {
    const pos = parseCellKey(sensorCell ?? "")
      ?? (group.orientation === "row"
        ? { r: activeLineIdx, c: 0 }
        : { r: 0, c: activeLineIdx });

    const cells: string[] = [];
    if (dir === "row") {
      for (let c = 0; c < grid.cols; c++) cells.push(cellKey(pos.r, c));
    } else {
      for (let r = 0; r < grid.rows; r++) cells.push(cellKey(r, pos.c));
    }

    const editableInTrack = cells.filter((k) => !isRetained(group, k));
    if (editableInTrack.length === 0) return;
    // Prefer the first empty editable cell; otherwise refresh the last one so
    // a total can be recalculated after edits.
    const target = editableInTrack.find((k) => !String(entries[k] ?? "").trim())
      ?? editableInTrack[editableInTrack.length - 1];

    let total = 0;
    let any = false;
    for (const k of cells) {
      if (k === target) continue;
      const raw = isRetained(group, k) ? expectedCellValue(group, k) : entries[k] ?? "";
      const n = cellNumber(raw);
      if (n !== null) { total += n; any = true; }
    }
    if (!any) return;
    onEntry(target, formatNumber(total));
    setEdit(null);
    onSensorCell(target);
  };


  /** Normal mode and the part BELOW the blue line → Row/Column set. */
  const focusCell = (key: string) => {
    onSensorCell(key);
    const line = lineIdxForCell(group, key);
    if (line !== null && (line !== activeLineIdx || isLongDivisionActivity(group.grid.structureId, group.grid.structureAttrs))) onActivateLine(line);
  };


  const grid = group.grid;
  const isMatrix = !!(grid as any).isMatrix;
  const matrixBrackets = (grid as any).matrixBrackets as { left?: string; right?: string } | undefined;

  // Smart Structure: the static layer belongs to the asset, not to a table.
  const structureId = (grid as any).structureId as string | undefined;
  const structureCells = useMemo(() => {
    const out: string[][] = [];
    for (let r = 0; r < grid.rows; r++) {
      const row: string[] = [];
      for (let c = 0; c < grid.cols; c++) {
        const k = cellKey(r, c);
        row.push(
          isRetained(group, k) ? expectedCellValue(group, k) : String(entries[k] ?? ""),
        );
      }
      out.push(row);
    }
    return out;
  }, [grid.rows, grid.cols, group, entries]);
  const lockedKeys = useMemo(() => {
    const out: string[] = [];
    for (let r = 0; r < grid.rows; r++) {
      for (let c = 0; c < grid.cols; c++) {
        const k = cellKey(r, c);
        if (isRetained(group, k)) out.push(k);
      }
    }
    return out;
  }, [grid.rows, grid.cols, group]);

  // Editable cells in reading order — the address book the StructureStage
  // uses to turn "caret is in this field" into "activate this line".
  const structureEditableKeys = useMemo(() => {
    const out: string[] = [];
    for (let r = 0; r < grid.rows; r++) {
      for (let c = 0; c < grid.cols; c++) {
        const k = cellKey(r, c);
        if (!isRetained(group, k)) out.push(k);
      }
    }
    return out;
  }, [grid.rows, grid.cols, group]);



  const headerMinWidth = (header: unknown, c: number) => {
    // On the Game writing surface the table must stay inside its frame, so
    // headers share the width by column weight instead of forcing a minWidth
    // that can overflow and clip the last column.
    if (fitToSurface) return 0;
    const text = String(header ?? "").trim();
    if (boardScaled) {
      const authoredEm = (lessonNoteFidelity ? (grid.colWidths?.[c] ?? 72) : 74) / emBase;
      return `${Math.max(authoredEm, text ? Math.max(3, (text.length + 1) * 0.62) : 0)}em`;
    }
    const fromHeader = text ? Math.max(48, (text.length + 1) * Math.max(9, (tableTextSize || 16) * 0.62)) : 0;
    const authored = lessonNoteFidelity ? (grid.colWidths?.[c] ?? 72) : 74;
    return Math.max(authored, fromHeader);
  };

  const toolbarBtn = "inline-flex h-8 shrink-0 items-center justify-center gap-0.5 rounded-md px-2 text-[12px] font-bold hover:bg-foreground/10";

  return (
    <div
      ref={hostRef}
      data-sb-table-object
      data-sb-table-obj-id={group.objId}
      style={{ color: ink, width: "100%" }}
    >
      {/* The Lesson Note grid is the complete Game object; its table label is
          not repeated above it. Smartboard keeps the collapsible lesson line.
          NB-29: an open Math Builder diagram (Venn, number-base table, …) is
          drawn without the small "▼ Two-set Venn diagram" header, which sat
          over the solved line above it; collapse/expand stays in the tools. */}
      {!lessonNoteFidelity && !(open && !(grid as any).object && isMathBuilderActivity(grid)) && (
        <button
          onClick={() => { onOpenChange(!open); }}
          className="inline-flex items-center gap-2 text-left"
          style={{ color: ink }}
        >
          {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          {isMatrix ? <span className="text-sm font-bold opacity-80">[ ]</span> : <Table2 className="h-4 w-4 opacity-70" />}
          <span className="text-[15px] font-semibold">{group.label}</span>
        </button>
      )}

      {/* NON-TABLE OBJECT — the teacher's diagram / graph / 3D scene / chart,
          rendered by its own node view exactly as it appears in the note. */}
      {open && (grid as any).object && (
        <div className={fitToSurface ? "mt-1.5 w-full min-w-0 overflow-visible" : "mt-1.5 overflow-auto"} style={{ maxWidth: "100%" }}>
          <SolutionObjectView
            nodeType={(grid as any).object.nodeType}
            attrs={(grid as any).object.attrs ?? {}}
          />
        </div>
      )}

      {open && !(grid as any).object && isMathBuilderActivity(grid) && (
        // Math Builders use the Smart Table click/place path: a compact
        // structure skin around the same cells, not StructureStage.
        <div className={fitToSurface ? "mt-1.5 w-full min-w-0 overflow-visible" : "mt-1.5 overflow-auto"} style={{ maxWidth: "100%" }}>
          <MathBuilderBoard
            group={group}
            entries={entries}
            sensorCell={sensorCell}
            editable={!!editable}
            ink={ink}
            onFocus={focusCell}
            correctKeys={correctKeys}
          />
        </div>
      )}

      {open && !(grid as any).object && !isMathBuilderActivity(grid) && structureId && canRenderStructure(structureId) && (
        <div className={fitToSurface ? "mt-1.5 w-full min-w-0 overflow-visible" : "mt-1.5 overflow-auto"} style={{ maxWidth: "100%" }}>
          <StructureStage
            structureId={structureId}
            structureAttrs={(grid as any).structureAttrs ?? {}}
            cells={structureCells}
            editable={!!editable}
            lockedKeys={lockedKeys}
            editableKeys={structureEditableKeys}
            sensorCell={sensorCell}
            onCellFocus={focusCell}
            onCellChange={(k, v) => { onEntry(k, v); focusCell(k); }}
          />
        </div>
      )}

      {open && !(grid as any).object && !isMathBuilderActivity(grid) && !(structureId && canRenderStructure(structureId)) && (
        <div data-table-frame className={fitToSurface ? "mt-1.5 w-full min-w-0 overflow-hidden" : "mt-1.5 overflow-auto"} style={{ maxWidth: "100%", textAlign: boardScaled && !fitToSurface ? "center" : undefined }}>
          <div className={isMatrix ? "inline-flex items-stretch gap-2" : fitToSurface ? "block w-full min-w-0" : "inline-block max-w-full"}>
            {isMatrix && matrixBrackets?.left && (
              <span className="select-none leading-none" style={{ color: ink, fontSize: boardScaled ? "3em" : 48 }}>{matrixBrackets.left}</span>
            )}
          <table
            className={isMatrix ? "border-separate border-spacing-x-4 border-spacing-y-2" : "border-collapse"}
            style={{ color: ink, fontSize: boardScaled ? boardFontSize(16) : tableTextSize, ...(boardScaled ? boardInkText() : {}), ...(fitToSurface && !isMatrix ? { width: "100%", maxWidth: "100%", tableLayout: "fixed" } : {}) }}
          >
            {!isMatrix && lessonNoteFidelity && (
              <colgroup>
                {Array.from({ length: grid.cols }, (_, c) => (
                  <col key={`col-${c}`} style={fitToSurface ? { width: `${100 * columnWeights[c] / totalColumnWeight}%` } : boardScaled ? { width: `${(grid.colWidths?.[c] ?? 72) / emBase}em`, minWidth: `${72 / emBase}em` } : { width: grid.colWidths?.[c] ?? 72, minWidth: 72 }} />
                ))}
              </colgroup>
            )}

            {grid.headers?.some((h) => String(h).trim()) && (
              <thead>
                <tr>
                  {grid.headers.map((h, c) => (
                    <th
                      key={`h-${c}`}
                      data-table-header
                      className="whitespace-nowrap text-center"
                      style={{
                        border: `${borderPx} solid ${border}`,
                        padding: padCss,
                        minWidth: headerMinWidth(h, c),
                        textAlign: lessonNoteFidelity ? (savedStyle?.textAlign ?? "center") : "center",
                        fontWeight: savedStyle?.headerBold === false ? 400 : 700,
                        background: lessonNoteFidelity ? savedStyle?.headerFill : undefined,
                        whiteSpace: "nowrap",
                      }}
                    >
                      {String(h ?? "").trim()
                        ? renderMathInline(String(h), `tas-h-${group.objId}-${c}`)
                        : "\u00A0"}
                    </th>
                  ))}
                </tr>
              </thead>
            )}
            <tbody>
              {Array.from({ length: grid.rows }, (_, r) => (
                <tr key={`r-${r}`}>
                  {Array.from({ length: grid.cols }, (_, c) => {
                    const k = cellKey(r, c);
                    // Smart Structure: structural cells are the teacher's
                    // drawing — always rendered, never editable.
                    const glyph = (grid as any).staticGlyphs?.[k] as string | undefined;
                    const structural = Array.isArray((grid as any).staticCells)
                      && ((grid as any).staticCells as string[]).includes(k);
                    const retained = structural || isRetained(group, k);
                    const inActive = !structural && activeCells.has(k);
                    const isSensor = !structural && sensorCell === k;
                    const value = structural
                      ? (glyph ?? "")
                      : retained ? expectedCellValue(group, k) : entries[k] ?? "";

                    const editing = !!edit && edit.key === k && !retained && editable;
                    const rowHasSub = advOn && hasSubs && !isMatrix
                      && Array.from({ length: grid.cols }, (_, cc) => cellKey(r, cc)).some((kk) => !!subcells[kk]);
                    const ownSub = advOn && !!subcells[k];
                    const subActive = ownSub && activeSub === k;
                    const subVal = String(entries[subKey(k)] ?? "");
                    // Answer band matches the working band above it, and every
                    // band in the row is the same height.
                    const answerMinHeight = rowHasSub ? bandMin(subcellRowHeights[r] ?? 0) : bandMin(0);

                    return (
                      <td
                        key={k}
                        onClick={(e) => {
                          if (structural) return;
                          // Calculate on the first answer-area click, before moving
                          // the sensor away from the working branch.
                          if (ownSub && !retained && editable) calculateSubcell(k);
                          if (!editing && !retained && editable) {
                            setEdit({ key: k, point: { x: e.clientX, y: e.clientY } });
                          }
                          focusCell(k);
                        }}
                        onDoubleClick={(event) => {
                          if (!ownSub || retained || !editable) return;
                          if ((event.target as Element).closest("[data-subcell-working-row]")) return;
                          event.preventDefault();
                          event.stopPropagation();
                          calculateSubcell(k);
                          setEdit(null);
                        }}
                        className="p-0 text-center tabular-nums"
                        style={{
                          border: isSensor
                            ? "2px solid hsl(40 85% 55%)"
                            : isMatrix ? "1px solid transparent" : `${borderPx} solid ${border}`,
                          background: inActive
                            ? dark ? "rgba(255,215,120,0.10)" : "rgba(255,215,120,0.22)"
                            : undefined,
                          minWidth: fitToSurface ? 0 : lessonNoteFidelity ? (grid.colWidths?.[c] ?? 72) : 74,
                          textAlign: lessonNoteFidelity ? (savedStyle?.textAlign ?? "center") : "center",
                          verticalAlign: "top",
                        }}
                      >
                        {rowHasSub && (
                          <div
                            className="flex items-start px-2 py-1"
                            data-subcell-working-row={r}
                            style={{
                              borderBottom: "2px solid hsl(217 85% 55%)",
                              background: subActive ? (dark ? "rgba(96,150,255,0.14)" : "rgba(59,130,246,0.08)") : undefined,
                              minHeight: bandMin(subcellRowHeights[r] ?? 0),
                            }}
                            onClick={(e) => {
                              // A cell with no Subcell of its own has nothing to type
                              // above the line: the tap opens its answer instead.
                              if (!ownSub) return;
                              e.stopPropagation();
                              if (!editable) return;
                              if (vaultedSubcells?.has(k)) { onOpenVault?.(k); return; }
                              setEdit(null);
                              // ABOVE the blue line → ONLY this cell's own Subcell set,
                              // and the Subcell becomes the input target.
                              setSubPoint({ x: e.clientX, y: e.clientY });
                              setActiveSub(k);
                              const subLine = subcellLineForCell(group, k);
                              if (subLine !== null && subLine !== activeLineIdx) onActivateLine(subLine);
                            }}
                          >
                            <div
                              className={`flex flex-1 items-start justify-center gap-1 ${fitToSurface ? "min-w-0 whitespace-pre-wrap break-words" : "min-w-max whitespace-pre"}`}
                              data-subcell-working-content={r}
                            >
                            <div className={`flex-1 text-center ${fitToSurface ? "min-w-0 whitespace-pre-wrap break-words" : "min-w-max whitespace-pre"}`}>
                            {ownSub && vaultedSubcells?.has(k) ? (
                              <span className={`block cursor-pointer ${fitToSurface ? "whitespace-pre-wrap break-words" : "whitespace-pre"} text-[0.85em] font-semibold`} style={{ color: dark ? "hsl(40 90% 70%)" : "hsl(30 70% 35%)" }}>
                                🔐 Vault — tap to open
                              </span>
                            ) : ownSub && subActive && editable ? (
                              <MathCellEditor
 suppressNativeKeyboard={noNativeKb}
                                value={subVal}
                                entryPoint={subPoint}
                                insertion={insertion?.key === subKey(k) ? insertion : null}
                                ink={colorFor(k)}
                                hideFocusRing
                                onChange={(v) => onEntry(subKey(k), v)}
                                onCommit={() => calculateActive()}
                              />
                            ) : ownSub ? (
                              <span className={`block cursor-text ${fitToSurface ? "whitespace-pre-wrap break-words" : "whitespace-pre"} text-[0.92em]`} style={{ color: dark ? "hsl(217 90% 78%)" : "hsl(217 60% 35%)" }}>
                                {subVal.trim() ? renderMathInline(subVal, `tas-s-${group.objId}-${k}`) : "\u00A0"}
                              </span>
                            ) : null}
                            </div>
                            {ownSub && subcellBadge ? <span className="shrink-0">{subcellBadge(k)}</span> : null}
                            </div>
                          </div>
                        )}
                        {retained || !editable ? (
                          <span data-sb-cell={k} data-sb-locked="1" data-correct-cell={correctKeys?.has(k) ? "1" : undefined} className={`block ${fitToSurface ? "whitespace-pre-wrap break-words" : "whitespace-nowrap"}${boardScaled ? "" : " opacity-90"}`} style={{ padding: padCss, color: colorFor(k), minHeight: answerMinHeight }}>
                            {String(value ?? "").trim()
                              ? renderMathInline(String(value), `tas-c-${group.objId}-${k}`)
                              : "\u00A0"}
                          </span>
                        ) : editing ? (
                          // THE universal math editor inside the cell: `@` asset
                          // picker, `#`/`##` powers and indices, `/` fractions.
                          <span data-sb-cell={k} data-correct-cell={correctKeys?.has(k) ? "1" : undefined} className="block" style={{ padding: padCss, color: colorFor(k), minHeight: answerMinHeight }}>
                            <MathCellEditor
 suppressNativeKeyboard={noNativeKb}
                              value={String(entries[k] ?? "")}
                              insertion={insertion?.key === k ? insertion : null}
                              ink={colorFor(k)}
                              hideFocusRing
                              entryPoint={edit!.point}
                              onChange={(v) => {
                                onEntry(k, v);
                              }}
                              onCommit={() => {
                                const raw = String(entries[k] ?? "");
                                const solved = tryEvaluate(raw);
                                if (solved !== null) onEntry(k, solved);
                                // THE SENSOR IS TEACHER-OWNED: committing a
                                // cell never walks to another cell. The next
                                // cell is chosen by tapping it.
                                setEdit(null);
                              }}
                            />
                          </span>
                        ) : (
                          <span
                            data-sb-cell={k}
                            data-correct-cell={correctKeys?.has(k) ? "1" : undefined}
                            className={`relative block cursor-text ${fitToSurface ? "whitespace-pre-wrap break-words" : "whitespace-nowrap"}`}
                            style={{ padding: padCss, color: colorFor(k), minHeight: answerMinHeight }}
                          >
                            {String(value ?? "").trim()
                              ? renderMathInline(String(value), `tas-c-${group.objId}-${k}`)
                              : (emptyCellBadge?.(k) ?? "\u00A0")}
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
            {isMatrix && matrixBrackets?.right && (
              <span className="select-none leading-none" style={{ color: ink, fontSize: boardScaled ? "3em" : 48 }}>{matrixBrackets.right}</span>
            )}
          </div>
        </div>
      )}

      {/* One tools icon always sits under the table; the controls stay hidden until opened. */}
      <div className={`mt-2 flex flex-col items-start gap-1 ${lessonNoteFidelity ? "" : ""}`} data-table-tools>
        <button
          type="button"
          data-table-tools-toggle
          aria-label="Table tools"
          aria-expanded={toolsOpen}
          title={toolsOpen ? "Hide table tools" : "Show table tools"}
          onClick={() => setToolsOpen((v) => !v)}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md hover:bg-foreground/10"
          style={{ color: ink }}
        >
          <SlidersHorizontal className="h-4 w-4" />
        </button>
        {toolsOpen && (
          <>
      <div
        className={`flex flex-nowrap items-center gap-1 overflow-x-auto ${lessonNoteFidelity ? "justify-start" : ""}`}
        data-table-tools-panel
      >
        {!lessonNoteFidelity && (
          <button
            onClick={() => { onOpenChange(!open); }}
            className={toolbarBtn}
            style={{ color: ink }}
          >
            {open ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            {open ? "Collapse" : "Expand"}
          </button>
        )}
        {open && editable && (
          <>
            <button
              onClick={() => { sumTrack("row"); }}
              className={toolbarBtn}
              style={{ color: "#fff", background: "hsl(217 85% 55%)" }}
              title="Sum Row — add every number in this row into its empty cell"
              aria-label="Sum Row"
            >
              ΣR
            </button>
            <button
              onClick={() => { sumTrack("col"); }}
              className={toolbarBtn}
              style={{ color: "#fff", background: "hsl(217 85% 55%)" }}
              title="Sum Column — add every number in this column into its empty cell"
              aria-label="Sum Column"
            >
              ΣC
            </button>
          </>
        )}

        {open && hasSubs && (
          <button
            onClick={() => { setAdvOn((v) => !v); if (activeSub) onSensorCell(activeSub); }}
            className={toolbarBtn}
            aria-pressed={advOn}
            aria-label="Advance"
            style={advOn ? { color: "#fff", background: "hsl(217 85% 55%)" } : { color: ink }}
            title="Advance: show or hide the working"
          >
            A
          </button>
        )}
        {afterAdvanceControls}
        {open && editable && advOn && activeSub && (
          <button
            onClick={() => { calculateActive(); }}
            className={toolbarBtn}
            style={{ color: ink }}
            title="Work out the active Subcell and put the result in its answer"
          >
            = Calculate
          </button>
        )}
        {editable && onClear && (
          <button
            onClick={() => { onClear(); }}
            className={toolbarBtn}
            style={{ color: ink }}
            title="Remove every value students entered — retained cells stay"
          >
            <Eraser className="h-3.5 w-3.5" /> Clear
          </button>
        )}
        {canDelete && onDelete && (
          <button
            onClick={() => { onDelete(); }}
            className={toolbarBtn}
            style={{ color: ink }}
            title="Remove the table from this board view — nothing is deleted"
          >
            <EyeOff className="h-3.5 w-3.5" /> Remove from board
          </button>
        )}
      </div>
      {open && (
        <div className="mt-2 flex flex-col items-start gap-1" data-table-graph-launch>
          <button
            type="button"
            data-smart-table-graph
            onClick={() => { setGraphPicker((v) => !v); }}
            className={toolbarBtn}
            style={graphPicker
              ? { color: "#fff", background: "hsl(217 85% 55%)" }
              : { color: ink }}
            aria-pressed={graphPicker}
            title="Choose axes and open the graph"
          >
            <LineChart className="h-3.5 w-3.5" /> Graph
          </button>
          {graphPicker && (
            <AxisPicker
              headers={headers}
              xCol={graphX}
              yCol={graphY}
              ink={ink}
              showOpen
              onChange={(next) => { setGraphX(next.xCol); setGraphY(next.yCol); }}
              onOpen={() => { setGraphOpen(true); }}
            />
          )}
        </div>
      )}
          </>
        )}
      </div>
      {graphOpen && graphX != null && graphY != null && (
        <TableGraphScreen
          headers={headers}
          cells={group.grid.cells ?? []}
          xCol={graphX}
          yCol={graphY}
          graphScore={normalizeGraphScore(group.grid.graphScore, group.grid.rows)}
          isTeacher={isTeacher}
          teacherAxes={teacherAxes}
          expectedLines={normalizeExpectedLines((group.grid as { graphExpectedLines?: unknown }).graphExpectedLines)}
          initialPoints={savedPlot?.points}
          initialConnect={normalizeConnect(savedPlot?.connect)}
          initialColor={savedPlot?.color}
          initialSeries={savedPlot?.series}
          onClose={closeGraph}
          onPointsChange={(points, connect, result, color, series) => {
            const plot: GraphPlot = {
              xCol: graphX,
              yCol: graphY,
              points,
              connect,
              color,
              series,
              earned: result.earned,
              maxPoints: result.maxPoints,
              correctCount: result.correctCount,
              label: result.label,
            };
            onEntry(GRAPH_PLOT_ENTRY_KEY, JSON.stringify(plot));
          }}
        />
      )}
    </div>
  );
};

export default TableActivityStage;

/** Exposed for the board: which member line a cell belongs to. */
export const cellTrack = (group: TableGroup, key: string): number | null => {
  const pos = parseCellKey(key);
  if (!pos) return null;
  return group.orientation === "row" ? pos.r : pos.c;
};

export const activeTrackOf = trackOf;
