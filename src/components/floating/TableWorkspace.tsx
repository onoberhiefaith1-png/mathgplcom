// Table Floating-Number Workspace — the live grid a highlighted table
// becomes on the Generated Floating Numbers page.
//
// Three independent controls:
//   • Orientation — Row vs Column (governs generation AND manual clicks)
//   • Generate    — rebuild every automatic line from the grid
//   • Retention   — teacher marks cells that stay visible (read-only) for
//                   students; every other cell is blank on the Smartboard.

import { useEffect, useState } from "react";
import { Plus, RefreshCw, Lock, Rows3, Columns3, Calculator } from "lucide-react";
import type { TableGrid, TableOrientation } from "@/lib/floating/tableGrid";
import { AxisPicker, GraphScoreFields } from "@/components/lessonnotes/math-tools/TableGraphControls";
import { normalizeGraphAxes, normalizeGraphScore, type GraphAxes, type GraphScore } from "@/lib/lessonnotes/tableGraph";
import { cellKey, isMathBuilderActivity, parseCellKey, subcellExpr } from "@/lib/floating/tableGrid";
import { isNumberBaseAddition } from "@/lib/lessonnotes/assets/verticalWorking";
import { StructureStage, canRenderStructure } from "@/components/structures/StructureStage";
import { renderMathInline } from "@/lib/notebook/mathRender";
import { SolutionObjectView } from "@/components/lessonnotes/SolutionObjectView";
import { VennLineBoard, type VennLineSummary } from "@/components/floating/VennLineBoard";
import { isVennGrid } from "@/lib/floating/vennLines";
import { isLongDivisionActivity } from "@/lib/lessonnotes/assets/divisionWorking";
import { DivisionSkin } from "@/components/smartboard/MathBuilderBoard";


interface Props {
  grid: TableGrid;
  /** The ONE floating number this whole table occupies in the lesson. */
  /** Main-path tag of this table, e.g. `T2`. */
  stepNo?: string;
  orientation: TableOrientation;
  retained: string[];
  retentionMode: boolean;
  /** Cells owned by the line currently being assembled (manual mode). */
  activeCells: string[];
  manualActive: boolean;
  lineCount: number;
  onOrientationChange: (o: TableOrientation) => void;
  onGenerate: () => void;
  onToggleRetention: () => void;
  onAddLine: () => void;
  onCellClick: (key: string) => void;
  graphScore?: GraphScore;
  onGraphScoreChange?: (score: GraphScore) => void;
  graphAxes?: GraphAxes;
  onGraphAxesChange?: (axes: GraphAxes) => void;
  /** Venn only: the diagram's lines and the cells each owns. */
  vennLines?: VennLineSummary[];
  onMoveVennValue?: (key: string, lineId: string) => void;
  children?: React.ReactNode;
}

const TableWorkspace = ({
  grid,
  stepNo,
  orientation,
  retained,
  retentionMode,
  activeCells,
  manualActive,
  lineCount,
  onOrientationChange,
  onGenerate,
  onToggleRetention,
  onAddLine,
  onCellClick,
  graphScore,
  onGraphScoreChange,
  graphAxes,
  onGraphAxesChange,
  vennLines,
  onMoveVennValue,
  children,
}: Props) => {
  const isVenn = isVennGrid(grid);
  const isDivision = isLongDivisionActivity(grid.structureId, grid.structureAttrs);
  const savedAxes = graphAxes ?? normalizeGraphAxes(grid.graphAxes, grid.cols);
  const [draftAxes, setDraftAxes] = useState<{ xCol: number | null; yCol: number | null }>({
    xCol: savedAxes?.xCol ?? null,
    yCol: savedAxes?.yCol ?? null,
  });
  useEffect(() => {
    const next = graphAxes ?? normalizeGraphAxes(grid.graphAxes, grid.cols);
    if (!next) return;
    setDraftAxes({ xCol: next.xCol, yCol: next.yCol });
  }, [graphAxes, grid.graphAxes, grid.cols]);

  const retainedSet = new Set(retained);
  const activeSet = new Set(activeCells);
  const isMatrix = !!grid.isMatrix;
  // Smart Structure: cells that are pure structure (bracket gutter, minus
  // column, divider) are retained by definition and never generate lines.
  const staticSet = new Set(grid.staticCells ?? []);


  const hint = retentionMode
    ? "Retention: click cells students should still see. Everything else is blank on the Smartboard."
    : manualActive
      ? `Click cells to add them to the new line — same ${orientation === "row" ? "row" : "column"} only.`
      : "Choose an orientation, then Generate, or use “+ Add Line” to build lines by clicking cells.";

  const isBuilder = !!grid.structureAttrs?.mathBuilder;
  const subMode = orientation === "subcell";
  const renderCellButton = (raw: string, k: string) => {
    // Subcell mode shows ONLY the calculation layer; normal answers stay
    // hidden (never deleted) so the two layers are never mixed.
    const v = subMode ? subcellExpr(grid, k) : raw;
    if (subMode && !v) {
      return <td key={k} className="px-3 py-1.5" style={{ border: "1px solid hsl(220 15% 40% / 0.25)", minWidth: 56 }} />;
    }
    const structural = staticSet.has(k);
    const isRetained = retainedSet.has(k);
    const inLine = activeSet.has(k);
    if (structural) {
      return (
        <td
          key={k}
          className="px-3 py-1.5 text-center select-none"
          style={{
            border: "1px dashed hsl(220 15% 40% / 0.3)",
            background: "hsl(220 12% 90%)",
            color: "hsl(220 20% 35%)",
            minWidth: 56,
          }}
          title="Retained structure — never a Floating Number"
        >
          {grid.staticGlyphs?.[k] || <span className="text-foreground/25">▨</span>}
        </td>
      );
    }
    return (
      <td
        key={k}
        onClick={() => onCellClick(k)}
        className="px-3 py-1.5 text-center cursor-pointer select-none tabular-nums hover:bg-foreground/5"
        style={{
          border: isMatrix ? (inLine ? "2px solid hsl(40 85% 45%)" : "1px solid transparent") : inLine
            ? "2px solid hsl(40 85% 45%)"
            : "1px solid hsl(220 15% 40% / 0.5)",
          background: isRetained ? "hsl(150 45% 88%)" : undefined,
          minWidth: 56,
        }}
        title={isRetained ? "Retained — visible to students" : k}
      >
        {v ? renderMathInline(v, `twc-${grid.objId}-${k}`) : <span className="text-foreground/25">·</span>}
      </td>
    );
  };

  return (
    <div
      className="rounded-md my-4"
      style={{
        border: "1px solid hsl(220 15% 60% / 0.35)",
        background: "hsl(38 38% 97%)",
      }}
    >
      <div data-table-options>
      {/* Control strip: Row, Column, Subcell, Retention, and Add graph. */}
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b" style={{ borderColor: "hsl(220 15% 60% / 0.25)" }} data-table-options-toolbar>
        <span className="text-[10px] uppercase tracking-[0.3em] text-foreground/55">
          {stepNo ? `${stepNo} · ` : ""}{grid.label} workspace
        </span>

        {!isVenn && <div className="inline-flex rounded-md overflow-hidden border border-foreground/20 ml-1" data-orientation-controls>
          <button
            onClick={() => onOrientationChange("row")}
            data-orientation="row"
            className="inline-flex items-center gap-1 text-xs px-2.5 py-1"
            style={orientation === "row"
              ? { background: "hsl(220 35% 18%)", color: "hsl(38 38% 96%)" }
              : { color: "hsl(220 35% 18%)" }}
          >
            <Rows3 className="h-3 w-3" /> Row
          </button>
          <button
            onClick={() => onOrientationChange("column")}
            data-orientation="column"
            className="inline-flex items-center gap-1 text-xs px-2.5 py-1"
            style={orientation === "column"
              ? { background: "hsl(220 35% 18%)", color: "hsl(38 38% 96%)" }
              : { color: "hsl(220 35% 18%)" }}
          >
            <Columns3 className="h-3 w-3" /> Column
          </button>
          {!isBuilder && <button
            onClick={() => onOrientationChange("subcell")}
            data-orientation="subcell"
            className="inline-flex items-center gap-1 text-xs px-2.5 py-1"
            title="Generate the Calculation Subcells cell by cell"
            style={orientation === "subcell"
              ? { background: "hsl(217 80% 45%)", color: "hsl(38 38% 96%)" }
              : { color: "hsl(220 35% 18%)" }}
          >
            <Calculator className="h-3 w-3" /> Subcell
          </button>}
        </div>}

        <button
          onClick={onGenerate}
          className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-md border border-foreground/20 hover:bg-foreground/5"
          style={{ color: "hsl(220 35% 18%)" }}
          title="Rebuild every automatic line from the table"
        >
          <RefreshCw className="h-3 w-3" /> Generate
        </button>

        <button
          onClick={onAddLine}
          className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-md border border-foreground/20 hover:bg-foreground/5"
          style={manualActive
            ? { background: "hsl(48 95% 88%)", color: "hsl(220 35% 18%)" }
            : { color: "hsl(220 35% 18%)" }}
        >
          <Plus className="h-3 w-3" /> Add Line
        </button>

        <button
          onClick={onToggleRetention}
          data-retention-toggle
          className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-md border border-foreground/20 hover:bg-foreground/5"
          style={retentionMode
            ? { background: "hsl(150 45% 82%)", color: "hsl(150 40% 18%)" }
            : { color: "hsl(220 35% 18%)" }}
          title="Mark cells students keep seeing"
        >
          <Lock className="h-3 w-3" /> Retention
        </button>

        <span className="ml-auto text-[11px] text-foreground/55 tabular-nums">
          {lineCount} line{lineCount === 1 ? "" : "s"}
        </span>
      </div>
      {!isBuilder && onGraphScoreChange && (
        <div
          className="px-3 py-2 border-b"
          style={{ borderColor: "hsl(220 15% 60% / 0.25)", color: "hsl(220 35% 18%)" }}
          data-add-graph-panel
        >
          <GraphScoreFields
            score={graphScore ?? normalizeGraphScore(grid.graphScore, grid.rows)}
            onChange={onGraphScoreChange}
          />
          {(graphScore ?? normalizeGraphScore(grid.graphScore, grid.rows)).enabled && onGraphAxesChange && (
            <div className="mt-2">
              <AxisPicker
                headers={grid.headers}
                xCol={draftAxes.xCol}
                yCol={draftAxes.yCol}
                onChange={(next) => {
                  setDraftAxes(next);
                  if (next.xCol != null && next.yCol != null && next.xCol !== next.yCol) {
                    onGraphAxesChange({ xCol: next.xCol, yCol: next.yCol });
                  }
                }}
              />
            </div>
          )}
        </div>
      )}
      </div>

      {/* NON-TABLE OBJECT (diagram, graph, 3D scene, animation, image). It has
          no editable cells: it travels as ONE placeable lesson object. */}
      {grid.object ? (
        <div className="px-3 py-3 overflow-x-auto">
          <div className="rounded-md bg-[hsl(38_30%_96%)] p-3 inline-block max-w-full">
            <SolutionObjectView nodeType={grid.object.nodeType} attrs={grid.object.attrs} />
          </div>
          <p className="mt-2 text-[11px] text-foreground/55 italic">
            Diagram object — press Generate to create the line that places it on the Smartboard.
          </p>
        </div>
      ) : (
      <>
      {/* Smart Structure — the teacher's own layout, preserved exactly. The
          static layer (bracket, rules, divider, alignment) is drawn by the
          asset itself; only the editable cells are pickable, as chips. */}
      {isDivision && !subMode ? (
        <div className="px-3 py-3 overflow-x-auto math-builder-paper">
          <DivisionSkin grid={grid} valueAt={(key) => {
            const cell = parseCellKey(key);
            return cell ? grid.cells[cell.r]?.[cell.c] ?? "" : "";
          }} retained={retainedSet} selected={activeSet} editable onFocus={onCellClick} />
          <p className="mt-2 text-[11px] text-foreground/55 italic">{hint}</p>
        </div>
      ) : grid.structureId && canRenderStructure(grid.structureId) ? (
        <div className="px-3 py-3 overflow-x-auto">
          <div className="rounded-md bg-[hsl(38_30%_96%)] p-3">
            <StructureStage
              structureId={grid.structureId}
              structureAttrs={grid.structureAttrs ?? {}}
              cells={grid.cells}
            />
          </div>
          {isVenn && vennLines ? (
            <VennLineBoard
              grid={grid}
              lines={vennLines}
              retained={retained}
              retentionMode={retentionMode}
              onRetain={onCellClick}
              onMove={(k, lineId) => onMoveVennValue?.(k, lineId)}
            />
          ) : !isNumberBaseAddition(grid.structureAttrs) && (
          <div className="mt-3 space-y-1.5" data-structure-value-grid>
            {grid.cells.map((row, r) => {
              const pick = row
                .map((v, c) => ({ v, c, k: cellKey(r, c) }))
                .filter((cell) => !staticSet.has(cell.k));
              if (!pick.length) return null;
              return (
                <div key={`sr-${r}`} className="flex flex-wrap items-center gap-1.5">
                  {!isMathBuilderActivity(grid) && (
                  <span className="w-14 shrink-0 text-[11px] text-foreground/50 tabular-nums">
                    Row {r + 1}
                  </span>
                  )}
                  {pick.map(({ v, k }) => (
                    <button
                      key={k}
                      onClick={() => onCellClick(k)}
                      className="rounded px-2 py-0.5 text-[13px] tabular-nums transition-colors"
                      style={{
                        border: activeSet.has(k)
                          ? "2px solid hsl(40 85% 45%)"
                          : "1px solid hsl(220 15% 40% / 0.45)",
                        background: retainedSet.has(k) ? "hsl(150 45% 88%)" : "transparent",
                        color: "hsl(220 35% 18%)",
                      }}
                      title={retainedSet.has(k) ? "Retained — visible to students" : k}
                    >
                      {v ? renderMathInline(v, `tws-${grid.objId}-${k}`) : "·"}
                    </button>
                  ))}
                </div>
              );
            })}
          </div>
          )}
          {!isVenn && <p className="mt-2 text-[11px] text-foreground/55 italic">{hint}</p>}
        </div>
      ) : (
      /* Grid */
      <div className="px-3 py-3 overflow-x-auto">
        <div className={isMatrix ? "inline-flex items-stretch gap-2" : undefined}>
          {isMatrix && grid.matrixBrackets?.left && (
            <span className="select-none text-[42px] leading-none" style={{ color: "hsl(220 35% 18%)" }}>
              {grid.matrixBrackets.left}
            </span>
          )}
        <table className={isMatrix ? "border-separate border-spacing-x-3 border-spacing-y-2 text-[16px]" : "border-collapse text-[14px]"} style={{ color: "hsl(220 35% 18%)" }}>
          {grid.headers.some((h) => h.trim()) && (
            <thead>
              <tr>
                {grid.headers.map((h, c) => (
                  <th
                    key={`h-${c}`}
                    className="px-3 py-1.5 font-semibold text-center"
                    style={{ border: "1px solid hsl(220 15% 40% / 0.5)", background: "hsl(38 30% 92%)" }}
                  >
                    {h ? renderMathInline(h, `twh-${grid.objId}-${c}`) : `C${c + 1}`}
                  </th>
                ))}
              </tr>
            </thead>
          )}
          <tbody>
            {grid.cells.map((row, r) => (
              <tr key={`r-${r}`}>
                {row.map((v, c) => {
                  const k = cellKey(r, c);
                  return renderCellButton(v, k);
                })}

              </tr>
            ))}
          </tbody>
        </table>
          {isMatrix && grid.matrixBrackets?.right && (
            <span className="select-none text-[42px] leading-none" style={{ color: "hsl(220 35% 18%)" }}>
              {grid.matrixBrackets.right}
            </span>
          )}
        </div>
        <p className="mt-2 text-[11px] text-foreground/55 italic">{hint}</p>
      </div>
      )}
      </>
      )}


      {/* Lines generated by this table */}
      {children && <div className="px-3 pb-3 space-y-1">{children}</div>}
    </div>
  );
};

export default TableWorkspace;
