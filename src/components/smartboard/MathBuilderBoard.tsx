// Math Builder board — the Smart Table interaction model, with the
// teacher's structure drawn as compact chrome around the same clickable
// cells. A pointer down on a value cell immediately selects it and hands
// that row or column to the floating-number panel. There is no separate
// StructureStage / SmartCell typing path on the student board.

import type { CSSProperties, ReactNode } from "react";
import { cellKey, parseCellKey } from "@/lib/floating/tableGrid";
import { VennDiagramSvg } from "@/components/lessonnotes/extensions/visuals/mathBuilders/VennDiagramSvg";
import {
  VENN_REGIONS,
  VENN_SPOTS,
  VENN_UNIVERSAL_KEY,
  normalizeVennShading,
  parseVennUniversal,
  vennNames,
  vennRegionLabel,
} from "@/lib/lessonnotes/assets/vennWorking";
import { expectedCellValue, isRetained, type TableEntries, type TableGroup } from "@/lib/smartboard/tableActivity";
import { isNumberBaseAddition, type WorkingRow } from "@/lib/lessonnotes/assets/verticalWorking";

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
      onPointerDown={(e) => selectCell(e, editable, retained, cell, onFocus)}
      onClick={(e) => selectCell(e, editable, retained, cell, onFocus)}
      className="p-0 text-center tabular-nums"
      style={{
        borderWidth: hideBox ? 0 : 1,
        borderStyle: "solid",
        borderColor: sensor ? "hsl(40 85% 55%)" : hideBox ? "transparent" : "currentColor",
        outline: sensor ? "2px solid hsl(40 85% 55%)" : "none",
        outlineOffset: sensor ? -1 : undefined,
        background: sensor ? "hsla(40, 85%, 55%, 0.16)" : "transparent",
        minWidth: compact ? "0.875rem" : "1.75rem",
        width: compact ? "0.875rem" : undefined,
        height: compact ? "0.925rem" : "1.85rem",
        padding: compact ? "0 2px" : "2px 5px",
        fontSize: compact ? "0.5em" : undefined,
        lineHeight: compact ? 1 : undefined,
        cursor: retained || !editable ? "default" : "pointer",
        touchAction: "manipulation",
        ...style,
      }}
    >
      {children ?? (value || "\u00A0")}
    </td>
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
    <table className="border-collapse font-mono text-[15px] leading-none" data-builder-skin="vertical">
      <thead>
        <tr>
          <th className="w-6 pr-1" />
          {headers.map((h, c) => (
            <th key={c} className="whitespace-nowrap px-1 py-0.5 text-center font-sans text-[11px] font-semibold opacity-80">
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
            className={isCarry ? "text-current/70" : undefined}
            style={{
              borderBottom: underAddend ? "2px solid currentColor" : undefined,
              borderTop: aboveAnswer ? "2px solid currentColor" : undefined,
            }}
          >
            <td className="w-6 pr-1 text-center opacity-80" aria-hidden="true">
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
              <td className="pl-0.5 align-baseline">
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
    <table className="border-collapse font-mono text-[15px] leading-none" data-builder-skin="grid">
      {headers.some((h) => String(h ?? "").trim()) && (
        <thead>
          <tr>
            {headers.map((h, c) => (
              <th key={c} className="whitespace-nowrap px-1 py-0.5 text-center font-sans text-[11px] font-semibold opacity-80">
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
                  <td key={k} data-sb-cell={k} data-sb-locked="1" className="px-1 text-center opacity-80">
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
    <div className="flex flex-wrap items-start gap-4" data-builder-skin={kind}>
      {kind === "builderbar" && (
        <div className="flex items-end gap-1.5 h-24" aria-hidden="true">
          {nums.map((n, i) => (
            <div key={i} className="w-6 rounded-t bg-current/70" style={{ height: `${Math.max(4, (n / Math.max(1, ...nums, 1)) * 100)}%` }} />
          ))}
        </div>
      )}
      {kind === "builderpie" && (
        <svg width="88" height="88" viewBox="0 0 88 88" aria-hidden="true">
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
      <table className="border-collapse font-mono text-[15px]">
        <tbody>
          {Array.from({ length: rows }, (_, r) => {
            const k = cellKey(r, 0);
            const retained = isRetained(group, k);
            const value = cellValue(group, entries, k);
            return (
              <tr key={k}>
                <th className="pr-2 text-left font-sans text-[12px] font-semibold opacity-80">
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
          minWidth: "2.25rem",
          height: "1.9rem",
          padding: "0 6px",
          border: `1px solid ${sensor ? "hsl(40 85% 55%)" : "currentColor"}`,
          outline: sensor ? "2px solid hsl(40 85% 55%)" : "none",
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
    <div className="relative block w-[30rem] max-w-full" style={{ aspectRatio: "2 / 1" }} data-builder-skin="venn">
      <VennDiagramSvg
        names={names}
        shading={shading}
        universalText={hasUniversalCell ? undefined : universal.label || undefined}
        className="absolute inset-0 h-full w-full"
      />
      {regionKeys.map((k) => (
        <span key={k} className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: VENN_SPOTS[k].x + "%", top: VENN_SPOTS[k].y + "%" }}>
          {placeholder(k)}
        </span>
      ))}
      {hasUniversalCell && (
        <span className="absolute inline-flex items-center gap-1" style={{ right: "3%", top: "5%" }} data-venn-universal-slot>
          <span>{universal.prefix || "ξ ="}</span>
          {placeholder(VENN_UNIVERSAL_KEY)}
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
      {root && <p className="font-sans text-[12px] opacity-70">Factor tree{root ? ` of ${root}` : ""}</p>}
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
  const body = isVenn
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
      className="not-prose inline-block max-w-full"
      style={{ color: ink, touchAction: "manipulation" }}
    >
      {body}
    </div>
  );
}

export default MathBuilderBoard;
