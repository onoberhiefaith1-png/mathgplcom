// Venn values grouped by line on the Floating Numbers page (NB-27).
//
// Every value is a chip on exactly one line. Move a chip by dragging it onto
// another line, or tap the chip and then tap the target line. A move never
// copies: the value leaves its old line.

import { useState } from "react";
import type { TableGrid } from "@/lib/floating/tableGrid";
import { unassignedVennKeys, vennCellLabel, vennCellValue } from "@/lib/floating/vennLines";
import { renderMathInline } from "@/lib/notebook/mathRender";

export interface VennLineSummary {
  lineId: string;
  label: string;
  cellKeys: string[];
}

interface Props {
  grid: TableGrid;
  lines: VennLineSummary[];
  retained: string[];
  retentionMode: boolean;
  onRetain: (key: string) => void;
  onMove: (key: string, lineId: string) => void;
}

const DRAG_TYPE = "application/x-venn-cell";

export function VennLineBoard({ grid, lines, retained, retentionMode, onRetain, onMove }: Props) {
  const [picked, setPicked] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const retainedSet = new Set(retained);
  const unassigned = unassignedVennKeys(
    lines.map((l) => ({ lineId: l.lineId, table: { objId: grid.objId, orientation: "row", cellKeys: l.cellKeys } })) as any,
    grid as any,
  );

  const chip = (k: string) => {
    const value = vennCellValue(grid as any, k);
    const isPicked = picked === k;
    return (
      <button
        key={k}
        type="button"
        draggable={!retentionMode}
        data-venn-chip={k}
        data-venn-picked={isPicked ? "true" : undefined}
        onDragStart={(e) => { e.dataTransfer.setData(DRAG_TYPE, k); e.dataTransfer.effectAllowed = "move"; setPicked(k); }}
        onDragEnd={() => setOver(null)}
        onClick={(e) => {
          e.stopPropagation();
          if (retentionMode) { onRetain(k); return; }
          setPicked(isPicked ? null : k);
        }}
        className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[13px] tabular-nums transition-colors"
        style={{
          border: isPicked ? "2px solid hsl(40 85% 45%)" : "1px solid hsl(220 15% 40% / 0.45)",
          background: retainedSet.has(k) ? "hsl(150 45% 88%)" : isPicked ? "hsl(48 95% 88%)" : "white",
          color: "hsl(220 35% 18%)",
          cursor: retentionMode ? "pointer" : "grab",
        }}
        title={`${vennCellLabel(grid as any, k)} — drag to another line, or tap then tap a line`}
      >
        <span className="text-[10px] text-foreground/55">{vennCellLabel(grid as any, k)}</span>
        {renderMathInline(value, `vlb-${grid.objId}-${k}`)}
      </button>
    );
  };

  const dropProps = (lineId: string) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      setOver(lineId);
    },
    onDragLeave: () => setOver((cur) => (cur === lineId ? null : cur)),
    onDrop: (e: React.DragEvent) => {
      const k = e.dataTransfer.getData(DRAG_TYPE);
      e.preventDefault();
      setOver(null);
      setPicked(null);
      if (k) onMove(k, lineId);
    },
    onClick: () => {
      if (!picked || retentionMode) return;
      onMove(picked, lineId);
      setPicked(null);
    },
  });

  return (
    <div className="mt-3 space-y-1.5" data-venn-line-board>
      {lines.length === 0 && (
        <p className="text-[12px] text-foreground/60">Press Generate to put every Venn value on one line.</p>
      )}
      {lines.map((l) => (
        <div
          key={l.lineId}
          data-venn-line={l.lineId}
          {...dropProps(l.lineId)}
          className="flex min-h-[34px] flex-wrap items-center gap-1.5 rounded-md px-2 py-1"
          style={{
            border: over === l.lineId ? "2px dashed hsl(40 85% 45%)"
              : picked ? "1px dashed hsl(220 15% 40% / 0.5)" : "1px solid hsl(220 15% 40% / 0.2)",
            background: over === l.lineId ? "hsl(48 95% 92%)" : undefined,
            cursor: picked ? "pointer" : undefined,
          }}
        >
          <span className="w-14 shrink-0 text-[11px] text-foreground/55">{l.label}</span>
          {l.cellKeys.filter((k) => vennCellValue(grid as any, k)).map(chip)}
          {!l.cellKeys.length && (
            <span className="text-[11px] italic text-foreground/45">{picked ? "Tap to move the value here" : "Empty — drag a value here"}</span>
          )}
        </div>
      ))}
      {unassigned.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 px-2 py-1" data-venn-unassigned>
          <span className="w-14 shrink-0 text-[11px] text-foreground/55">Not on a line</span>
          {unassigned.map(chip)}
        </div>
      )}
      <p className="text-[11px] italic text-foreground/55">
        {retentionMode
          ? "Retention: tap values students should still see."
          : "Drag a value onto another line, or tap it then tap the line. Each value lives on exactly one line."}
      </p>
    </div>
  );
}
