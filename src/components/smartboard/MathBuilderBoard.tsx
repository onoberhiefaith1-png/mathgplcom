// Math Builder board — the Smart Table interaction model, with the
// teacher's structure drawn as compact chrome around the same clickable
// cells. A pointer down on a value cell immediately selects it and hands
// that row or column to the floating-number panel. There is no separate
// StructureStage / SmartCell typing path on the student board.

import type { CSSProperties, ReactNode } from "react";
import { cellKey, parseCellKey } from "@/lib/floating/tableGrid";
import { boardFontSize, boardHairline, boardInkText } from "@/lib/smartboard/boardText";
import { VennDiagramSvg } from "@/components/lessonnotes/extensions/visuals/mathBuilders/VennDiagramSvg";
import {
  VENN_REGIONS,
  VENN_SPOTS,
  VENN_UNIVERSAL_KEY,
  VENN_UNIVERSAL_PREFIX,
  normalizeVennShading,
  parseVennUniversal,
  vennNames,
  vennRegionLabel,
} from "@/lib/lessonnotes/assets/vennWorking";
import { expectedCellValue, isRetained, type TableEntries, type TableGroup } from "@/lib/smartboard/tableActivity";
import { isNumberBaseAddition, type WorkingRow } from "@/lib/lessonnotes/assets/verticalWorking";
import { isLongDivisionActivity } from "@/lib/lessonnotes/assets/divisionWorking";
import { renderMathInline } from "@/lib/notebook/mathRender";

interface Props {
  group: TableGroup;
  entries: TableEntries;
  sensorCell: string | null;
  editable?: boolean;
  ink?: string;
  onFocus: (key: string) => void;
  /** Cells the existing table grading marks correct (attribute only: the
   *  writing never changes colour; completion shows on the coin). */
  correctKeys?: ReadonlySet<string>;
}

const PLACE_10 = ["Units", "Tens", "Hundreds", "Thousands", "Ten thousands", "Hundred thousands", "Millions"];

const placeHeaders = (cols: number, radix: number): string[] => {
  if (radix === 10) {
    return Array.from({ length: cols }, (_, c) => PLACE_10[cols - 1 - c] ?? `10^${cols - 1 - c}`);
  }
  return Array.from({ length: cols }, (_, c) => {
    const exp = cols - 1 - c;
    try {
      const value = (BigInt(radix) ** BigInt(exp)).toString();
      return value.length > 5 ? `${radix}^${exp}` : `${value}s`;
    } catch {
      return `${radix}^${exp}`;
    }
  });
};

const cellValue = (group: TableGroup, entries: TableEntries, key: string): string =>
  isRetained(group, key) ? expectedCellValue(group, key) : String(entries[key] ?? "");

const selectCell = (
  event: { stopPropagation: () => void; preventDefault: () => void },
  editable: boolean,
  retained: boolean,
  key: string,
  onFocus: (key: string) => void,
) => {
  event.stopPropagation();
  event.preventDefault();
  if (!editable || retained) return;
  onFocus(key);
};

function ValueCell({
  cell,
  value,
  sensor,
  retained,
  editable,
  onFocus,
  children,
  style,
  invisible,
  compact,
  divisionLabel,
}: {
  cell: string;
  value: string;
  sensor: boolean;
  retained: boolean;
  editable: boolean;
  onFocus: (key: string) => void;
  children?: ReactNode;
  style?: CSSProperties;
  invisible?: boolean;
  compact?: boolean;
  divisionLabel?: string;
}) {
  const hideBox = invisible && !sensor;
  return (
    <td
      data-sb-cell={cell}
      data-sb-filled={value.trim() ? "1" : "0"}
      data-sb-sensor={sensor ? "1" : undefined}
      data-sb-locked={retained ? "1" : "0"}
      data-sb-hit="1"
      data-sb-carry={compact ? "1" : undefined}
      onPointerDown={(e) => {
        // A division cell becomes the placement target only after activation.
        // Crossing other cells on the way to the tray keeps the target pinned.
        if (divisionLabel) e.stopPropagation();
        else selectCell(e, editable, retained, cell, onFocus);
      }}
      onClick={(e) => selectCell(e, editable, retained, cell, onFocus)}
      className="p-0 text-center tabular-nums"
      style={{
        borderWidth: divisionLabel ? undefined : hideBox ? 0 : boardHairline(0.04),
        borderStyle: divisionLabel ? undefined : "solid",
        borderColor: divisionLabel ? undefined : sensor ? "hsl(40 85% 55%)" : hideBox ? "transparent" : "currentColor",
        outline: sensor ? `${boardHairline(0.06)} solid hsl(40 85% 55%)` : "none",
        outlineOffset: sensor ? -1 : undefined,
        background: sensor ? "hsla(40, 85%, 55%, 0.16)" : "transparent",
        // em of THIS cell: a carry cell (font 0.5em) is exactly half a value
        // cell, and both follow the board writing size.
        minWidth: "1.5em",
        width: compact ? "1.5em" : undefined,
        height: "1.6em",
        padding: compact ? "0 0.15em" : "0.1em 0.3em",
        fontSize: compact ? "0.5em" : undefined,
        lineHeight: compact ? 1 : undefined,
        cursor: retained || !editable ? "default" : "pointer",
        touchAction: "manipulation",
        ...style,
      }}
    >
      {divisionLabel && editable && !retained ? (
        <button type="button" aria-label={divisionLabel + (value ? ", " + value : ", blank")}
          className="block min-h-[1.4em] w-full text-inherit">
          {children ?? (value || "\u00A0")}
        </button>
      ) : children ?? (value || "\u00A0")}
    </td>
  );
}

export function DivisionSkin({ grid, valueAt, sensorCell, editable, onFocus, retained, selected }: {
  grid: TableGroup["grid"];
  valueAt: (key: string) => string;
  sensorCell?: string | null;
  editable: boolean;
  onFocus: (key: string) => void;
  retained: ReadonlySet<string>;
  /** The author can select values directly in the division layout. */
  selected?: ReadonlySet<string>;
}) {
  const attrs = grid.structureAttrs;
  const polynomial = attrs?.mathBuilder === "polynomialLongDivision";
  const rows = polynomial && Array.isArray(attrs?.rows) ? attrs.rows as WorkingRow[] : [];
  const divisorColumns = polynomial ? Number(attrs?.divisorColumns) || 1 : 1;
  const fixed = new Set(grid.staticCells ?? []);
  const widths = Array.from({ length: grid.cols }, (_, c) => Math.max(
    polynomial ? 3.5 : 2.25,
    ...grid.cells.map((row) => (row[c] ?? "").replace(/\\frac|[{}_\^]/g, "").length + 1.5),
  ));
  const rule = `${boardHairline(0.07)} solid currentColor`;
  return (
    <table data-division-layout={polynomial ? "polynomialLongDivision" : "longDivision"}
      aria-label={grid.label} className="border-collapse tabular-nums" style={{ fontSize: "1em" }}>
      <tbody>
        {grid.cells.map((row, r) => {
          const role = rows[r]?.role ?? (r === 0 ? "Quotient" : r === 1 ? "Dividend" : r === grid.rows - 1 ? "Remainder" : "Working row " + (r - 1));
          const line = r === 1 || (polynomial ? rows[r]?.rule : r > 1 && r % 2 === 1 && attrs?.autoLine !== false);
          const minus = polynomial ? rows[r]?.symbol : r > 1 && r % 2 === 0 && attrs?.autoMinus !== false ? "−" : "";
          return (
            <tr key={r} data-working-row={role}>
              {row.map((_, c) => {
                const key = cellKey(r, c);
                const layout = {
                  borderTop: line && c >= divisorColumns ? rule : undefined,
                  borderLeft: r === 1 && c === divisorColumns ? rule : undefined,
                  minWidth: widths[c] + "ch",
                  whiteSpace: "nowrap" as const,
                };
                if (fixed.has(key)) return (
                  <td key={key} style={layout} className="text-center">
                    {c === divisorColumns - 1 && minus ? minus : "\u00A0"}
                  </td>
                );
                const value = valueAt(key);
                const label = r === 1 && c < divisorColumns ? `Divisor, term ${c + 1}` : `${role}, position ${c - divisorColumns + 1}`;
                const content = polynomial && value ? renderMathInline(value, key, { nowrap: true }) : value;
                if (selected) return (
                  <td key={key} style={layout} className="text-center">
                    <button type="button" aria-label={label + ", " + value}
                      aria-pressed={selected.has(key) || retained.has(key)}
                      onClick={() => onFocus(key)}
                      className={`min-h-8 min-w-full rounded px-1 ${retained.has(key) ? "bg-emerald-100" : selected.has(key) ? "bg-amber-200" : "hover:bg-amber-100"}`}>
                      {content}
                    </button>
                  </td>
                );
                return (
                  <ValueCell key={key} cell={key} value={value} sensor={sensorCell === key}
                    retained={retained.has(key)} editable={editable} onFocus={onFocus}
                    invisible divisionLabel={label}
                    style={layout}>
                    {content || undefined}
                  </ValueCell>
                );
              })}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function VerticalSkin({ group, entries, sensorCell, editable, onFocus }: Props) {
  const attrs = (group.grid.structureAttrs ?? {}) as Record<string, unknown>;
  const rows = (Array.isArray(attrs.rows) ? attrs.rows : []) as WorkingRow[];
  const width = rows[0]?.values?.length ?? group.grid.cols;
  const kind = String(attrs.mathBuilder ?? "");
  const radix = Number(attrs.radix ?? (kind && kind !== "verticalAddition" && kind !== "verticalSubtraction" && kind !== "verticalMultiplication" && kind !== "decimalArithmetic" ? 2 : 10));
  const base = Number.isFinite(radix) && radix >= 2 ? radix : 10;
  const showBase = base !== 10 && kind !== "decimalArithmetic";
  const headers = placeHeaders(width, base);
  const isNba = isNumberBaseAddition(attrs);
  const carry = (row: WorkingRow) => (isNba || showBase) && row.role === "Carry";
  const lastAddend = [...rows].reverse().find((row) => row.role === "Second number" || !!row.symbol && row.role !== "Result") ?? rows[rows.length - 2];

  return (
    <table className="border-collapse leading-none" style={{ fontSize: "1em" }} data-builder-skin="vertical">
      <thead>
        <tr>
          <th style={{ width: "1.5em", paddingRight: "0.25em" }} />
          {headers.map((h, c) => (
            <th key={c} className="whitespace-nowrap text-center" style={{ fontSize: "1em", padding: "0.2em 0.4em" }}>
              {h}
            </th>
          ))}
          {showBase && <th />}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, r) => {
          const isCarry = carry(row);
          const underAddend = lastAddend != null && row === lastAddend;
          const aboveAnswer = !!row.rule;
          return (
          <tr
            key={r}
            data-working-row={row.role}
            data-carry-row={isCarry ? "1" : undefined}
                        style={{
              borderBottom: underAddend ? `${boardHairline(0.07)} solid currentColor` : undefined,
              borderTop: aboveAnswer ? `${boardHairline(0.07)} solid currentColor` : undefined,
            }}
          >
            <td className="text-center" style={{ width: "1.5em", paddingRight: "0.25em" }} aria-hidden="true">
              {isCarry ? <span data-carry-label="">R</span> : row.symbol ?? ""}
            </td>
            {Array.from({ length: width }, (_, c) => {
              const k = cellKey(r, c);
              const retained = isRetained(group, k);
              const value = cellValue(group, entries, k);
              return (
                <ValueCell
                  key={k}
                  cell={k}
                  value={value}
                  sensor={sensorCell === k}
                  retained={retained}
                  editable={editable !== false}
                  onFocus={onFocus}
                  invisible={isNba}
                  compact={isCarry}
                />
              );
            })}
            {showBase && (
              <td className="align-baseline" style={{ paddingLeft: "0.1em" }}>
                {!isCarry && <sub data-base-label aria-label={`base ${base}`}>{base}</sub>}
              </td>
            )}
          </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function GridSkin({
  group, entries, sensorCell, editable, onFocus, leadingStatic,
}: Props & { leadingStatic?: boolean }) {
  const grid = group.grid;
  const staticCells = new Set((grid as { staticCells?: string[] }).staticCells ?? []);
  const glyphs = ((grid as { staticGlyphs?: Record<string, string> }).staticGlyphs ?? {});
  const headers = grid.headers ?? [];
  return (
    <table className="border-collapse leading-none" style={{ fontSize: "1em" }} data-builder-skin="grid">
      {headers.some((h) => String(h ?? "").trim()) && (
        <thead>
          <tr>
            {headers.map((h, c) => (
              <th key={c} className="whitespace-nowrap text-center" style={{ fontSize: "1em", padding: "0.2em 0.4em" }}>
                {String(h ?? "").trim() || "\u00A0"}
              </th>
            ))}
          </tr>
        </thead>
      )}
      <tbody>
        {Array.from({ length: grid.rows }, (_, r) => (
          <tr key={r}>
            {Array.from({ length: grid.cols }, (_, c) => {
              const k = cellKey(r, c);
              const structural = staticCells.has(k);
              const retained = structural || isRetained(group, k);
              const value = structural ? String(glyphs[k] ?? grid.cells?.[r]?.[c] ?? "") : cellValue(group, entries, k);
              if (structural || (leadingStatic && c === 0 && retained)) {
                return (
                  <td key={k} data-sb-cell={k} data-sb-locked="1" className="text-center" style={{ padding: "0 0.25em" }}>
                    {value || "\u00A0"}
                  </td>
                );
              }
              return (
                <ValueCell
                  key={k}
                  cell={k}
                  value={value}
                  sensor={sensorCell === k}
                  retained={retained}
                  editable={editable !== false}
                  onFocus={onFocus}
                />
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function KeySkin({ group, entries, sensorCell, editable, onFocus, kind }: Props & { kind: string }) {
  const attrs = (group.grid.structureAttrs ?? {}) as Record<string, any>;
  const labels: string[] = Array.isArray(attrs.labels) ? attrs.labels.map((v: unknown) => String(v ?? "")) : [];
  const rows = group.grid.rows;
  const values = Array.from({ length: rows }, (_, r) => cellValue(group, entries, cellKey(r, 0)));
  const nums = values.map((v) => Number(v) || 0);
  const total = nums.reduce((a, b) => a + b, 0) || 1;
  return (
    <div className="flex flex-wrap items-start" style={{ gap: "1em" }} data-builder-skin={kind}>
      {kind === "builderbar" && (
        <div className="flex items-end" style={{ gap: "0.4em", height: "6.4em" }} aria-hidden="true">
          {nums.map((n, i) => (
            <div key={i} className="rounded-t bg-current/70" style={{ width: "1.6em", height: `${Math.max(4, (n / Math.max(1, ...nums, 1)) * 100)}%` }} />
          ))}
        </div>
      )}
      {kind === "builderpie" && (
        <svg width="5.9em" height="5.9em" viewBox="0 0 88 88" aria-hidden="true">
          {(() => {
            let angle = 0;
            const cx = 44, cy = 44, r = 36;
            return nums.map((n, i) => {
              const sweep = (n / total) * 360;
              const a0 = (angle * Math.PI) / 180;
              angle += sweep;
              const a1 = (angle * Math.PI) / 180;
              const d = `M ${cx} ${cy} L ${cx + r * Math.cos(a0)} ${cy + r * Math.sin(a0)} A ${r} ${r} 0 ${sweep > 180 ? 1 : 0} 1 ${cx + r * Math.cos(a1)} ${cy + r * Math.sin(a1)} Z`;
              return <path key={i} d={d} fill="currentColor" opacity={0.3 + (i % 3) * 0.2} />;
            });
          })()}
        </svg>
      )}
      <table className="border-collapse" style={{ fontSize: "1em" }}>
        <tbody>
          {Array.from({ length: rows }, (_, r) => {
            const k = cellKey(r, 0);
            const retained = isRetained(group, k);
            const value = cellValue(group, entries, k);
            return (
              <tr key={k}>
                <th className="text-left" style={{ fontSize: "0.8em", paddingRight: "0.5em" }}>
                  {labels[r] || `Item ${r + 1}`}
                </th>
                <ValueCell
                  cell={k}
                  value={value}
                  sensor={sensorCell === k}
                  retained={retained}
                  editable={editable !== false}
                  onFocus={onFocus}
                />
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** The Venn drawing is sized in em of the board text, so its labels (drawn in
 *  viewBox units) come out at exactly one board text size: 400 units across
 *  VENN_BOX_EM em means one em = 400 / VENN_BOX_EM units. */
const VENN_BOX_EM = 20;
const VENN_VIEWBOX_W = 400;

/** VENN (NB-27): the real diagram — rectangle, two circles, set names,
 *  universal label and the teacher's shading — with one placeholder at each
 *  region's value spot. The drawing is a fixed-aspect block in normal flow,
 *  so it reserves its own height and never overlaps the lines around it. */
function VennSkin({ group, entries, sensorCell, editable, onFocus, correctKeys }: Props) {
  const attrs = (group.grid.structureAttrs ?? {}) as Record<string, unknown>;
  const names = vennNames(attrs);
  const shading = normalizeVennShading(attrs.shading);
  const universal = parseVennUniversal(attrs.universal);
  const hasUniversalCell = (group.grid.cells?.[0]?.length ?? 0) > 4;
  const placeholder = (k: string) => {
    const retained = isRetained(group, k);
    const value = cellValue(group, entries, k);
    const sensor = sensorCell === k;
    const at = parseCellKey(k);
    const region = at ? VENN_REGIONS[at.c] : undefined;
    return (
      <button
        type="button"
        key={k}
        data-sb-cell={k}
        data-sb-filled={value.trim() ? "1" : "0"}
        data-sb-sensor={sensor ? "1" : undefined}
        data-sb-locked={retained ? "1" : "0"}
        data-sb-hit="1"
        data-correct-cell={correctKeys?.has(k) ? "1" : undefined}
        aria-label={k === VENN_UNIVERSAL_KEY ? "Universal set" : region ? vennRegionLabel(region, names) : k}
        onPointerDown={(e) => selectCell(e, editable !== false, retained, k, onFocus)}
        onClick={(e) => selectCell(e, editable !== false, retained, k, onFocus)}
        className="inline-flex items-center justify-center rounded-sm tabular-nums"
        style={{
          minWidth: "1.7em",
          height: "1.6em",
          padding: "0 0.3em",
          font: "inherit",
          border: `${boardHairline(0.04)} solid ${sensor ? "hsl(40 85% 55%)" : "currentColor"}`,
          outline: sensor ? `${boardHairline(0.06)} solid hsl(40 85% 55%)` : "none",
          background: sensor ? "hsla(40, 85%, 55%, 0.16)" : "hsla(0, 0%, 100%, 0.7)",
          color: "inherit",
          cursor: retained || editable === false ? "default" : "pointer",
          touchAction: "manipulation",
        }}
      >
        {value || "\u00A0"}
      </button>
    );
  };
  const regionKeys = [0, 1, 2, 3].map((c) => cellKey(0, c));
  return (
    <div className="relative block max-w-full" style={{ width: `${VENN_BOX_EM}em`, aspectRatio: "2 / 1" }} data-builder-skin="venn">
      <VennDiagramSvg
        names={names}
        shading={shading}
        fontUnits={VENN_VIEWBOX_W / VENN_BOX_EM}
        universalText={hasUniversalCell || !universal.value ? undefined : universal.label}
        className="absolute inset-0 h-full w-full"
      />
      {regionKeys.map((k) => (
        <span key={k} className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: VENN_SPOTS[k].x + "%", top: VENN_SPOTS[k].y + "%" }}>
          {placeholder(k)}
        </span>
      ))}
      {hasUniversalCell ? (
        <span className="absolute inline-flex items-center gap-1" style={{ right: "3%", top: "5%" }} data-venn-universal-slot>
          <span>{universal.prefix || VENN_UNIVERSAL_PREFIX}</span>
          {placeholder(VENN_UNIVERSAL_KEY)}
        </span>
      ) : !universal.value && (
        // NB-29: no universal value to place — the ξ label and an empty
        // placeholder still show, so the diagram always reads "ξ = □".
        <span className="absolute inline-flex items-center gap-1" style={{ right: "3%", top: "5%" }}
          data-venn-universal-slot data-venn-universal-blank>
          <span>{universal.prefix || VENN_UNIVERSAL_PREFIX}</span>
          <span aria-label="Universal set" className="inline-block rounded-sm"
            style={{ minWidth: "1.7em", height: "1.6em", border: `${boardHairline(0.04)} solid currentColor`, background: "hsla(0, 0%, 100%, 0.7)" }} />
        </span>
      )}
    </div>
  );
}

function TreeSkin(props: Props) {
  const { group, entries, sensorCell, editable, onFocus } = props;
  const attrs = (group.grid.structureAttrs ?? {}) as Record<string, any>;
  const root = String(attrs.source ?? attrs.root ?? group.grid.cells?.[0]?.[0] ?? "");
  return (
    <div className="inline-flex flex-col items-start gap-1" data-builder-skin="tree">
      {root && <p style={{ fontSize: "0.8em" }}>Factor tree{root ? ` of ${root}` : ""}</p>}
      <GridSkin group={group} entries={entries} sensorCell={sensorCell} editable={editable !== false} onFocus={onFocus} />
    </div>
  );
}

export function MathBuilderBoard({
  group,
  entries,
  sensorCell,
  editable = true,
  ink,
  onFocus,
  correctKeys,
}: Props) {
  const structureId = String((group.grid as { structureId?: string }).structureId ?? "");
  const kind = String(group.grid.structureAttrs?.mathBuilder ?? structureId);
  const isVertical = structureId === "buildervertical"
    || ["baseAddition", "baseSubtraction", "baseMultiplication", "verticalAddition", "verticalSubtraction", "verticalMultiplication", "decimalArithmetic"].includes(kind);
  const isLadder = structureId === "divisionladder" || structureId === "primefactorisation" || structureId === "builderdivision"
    || kind === "lcmLadder" || kind === "hcfLadder" || kind === "primeLadder";
  const isChart = structureId === "builderbar" || structureId === "builderpie" || kind === "barChart" || kind === "pieChart";
  const isTree = structureId === "builderfactortree";

  const isVenn = structureId === "buildervenn";
  const body = isLongDivisionActivity(structureId, group.grid.structureAttrs)
    ? <DivisionSkin grid={group.grid} valueAt={(key) => cellValue(group, entries, key)} sensorCell={sensorCell}
        editable={editable} onFocus={onFocus} retained={new Set(group.retained)} />
    : isVenn
    ? <VennSkin group={group} entries={entries} sensorCell={sensorCell} editable={editable !== false} onFocus={onFocus} correctKeys={correctKeys} />
    : isVertical && Array.isArray(group.grid.structureAttrs?.rows)
    ? <VerticalSkin group={group} entries={entries} sensorCell={sensorCell} editable={editable !== false} onFocus={onFocus} />
    : isChart
      ? <KeySkin group={group} entries={entries} sensorCell={sensorCell} editable={editable !== false} onFocus={onFocus} kind={structureId || kind} />
      : isTree
        ? <TreeSkin group={group} entries={entries} sensorCell={sensorCell} editable={editable !== false} onFocus={onFocus} />
        : <GridSkin group={group} entries={entries} sensorCell={sensorCell} editable={editable !== false} onFocus={onFocus} leadingStatic={isLadder || structureId === "baseconversion"} />;

  return (
    <div
      data-math-builder-board
      data-nba-board={isNumberBaseAddition(group.grid.structureAttrs) ? "1" : undefined}
      data-structure-id={structureId || undefined}
      className="not-prose mx-auto block w-fit max-w-full"
      // The board's standard writing size: text, cells, rules and diagrams
      // below are all em of this, so zoom scales them together.
      style={{ color: ink, touchAction: "manipulation", fontSize: boardFontSize(15), ...boardInkText() }}
    >
      {body}
    </div>
  );
}

export default MathBuilderBoard;
