// Number-Base Conversion — repeated-division layout with one visible
// vertical divider. Opens empty (no seeded base or rows). "R" marks the
// remainder column (invisible cells so digits stay aligned). Advanced
// settings in the right-hand Properties Panel; row buttons in the bottom
// toolbar.

import { useCallback, useMemo, useState } from "react";
import { useHoverIdleVisibility } from "@/hooks/useHoverIdleVisibility";
import { Plus, Minus } from "lucide-react";
import { SmartCell } from "../smarttable/SmartCell";
import { useRegisterAssetEditor } from "@/hooks/useAssetSelection";
import {
  PanelGroup, PanelRow, PanelNumber,
} from "@/components/lessonnotes/panel/panelPrimitives";
import { AssetBottomToolbar } from "@/components/lessonnotes/panel/AssetBottomToolbar";

interface Attrs {
  base?: string;
  rows?: Array<{ b?: string; q: string; r: string }>;
  fontSize?: number;
  rowHeight?: number;
  colWidth?: number;
  dividerThickness?: number;
}

interface Props {
  attrs: Record<string, unknown>;
  onChange: (patch: Record<string, unknown>) => void;
  selected?: boolean;
  /** Smart Structure board mode: static layer preserved, authoring chrome off. */
  board?: boolean;
}

function normalize(a: Record<string, unknown>): Required<Attrs> {
  return {
    base: typeof a.base === "string" ? a.base : "",
    rows: Array.isArray(a.rows) && (a.rows as any[]).length
      ? (a.rows as NonNullable<Attrs["rows"]>)
      : [{ q: "", r: "" }],
    fontSize: Number(a.fontSize) || 22,
    rowHeight: Number(a.rowHeight) || 40,
    colWidth: Number(a.colWidth) || 68,
    dividerThickness: Number(a.dividerThickness) || 3,
  };
}

export function BaseConversion({ attrs, onChange, selected, board }: Props) {
  const m = useMemo(() => normalize(attrs), [attrs]);
  const patch = useCallback((p: Partial<Attrs>) => onChange({ ...p }), [onChange]);

  const isBuilder = attrs.mathBuilder === "baseConversion";
  const setValue = (index: number, column: "b" | "q" | "r", value: string) => {
    patch({ rows: m.rows.map((row, i) => i === index ? { ...row, [column]: value } : row) });
  };
  const addRow = () => patch({ rows: [...m.rows, { q: "", r: "" }] });
  const delRow = () => m.rows.length > 1 && patch({ rows: m.rows.slice(0, -1) });

  const editor = useMemo(() => (
    <div>
      <PanelGroup label="Sizing">
        <PanelRow label="Font size"><PanelNumber value={m.fontSize} min={10} max={40} onChange={(v) => patch({ fontSize: v })} /></PanelRow>
        <PanelRow label="Row height"><PanelNumber value={m.rowHeight} min={20} max={80} onChange={(v) => patch({ rowHeight: v })} /></PanelRow>
        <PanelRow label="Column width"><PanelNumber value={m.colWidth} min={30} max={140} onChange={(v) => patch({ colWidth: v })} /></PanelRow>
        <PanelRow label="Divider thickness"><PanelNumber value={m.dividerThickness} min={1} max={6} onChange={(v) => patch({ dividerThickness: v })} /></PanelRow>
      </PanelGroup>
    </div>
  ), [m.fontSize, m.rowHeight, m.colWidth, m.dividerThickness, patch]);
  useRegisterAssetEditor(!!selected && !board, "baseConversion", "Base conversion", editor);

  const { visible: toolbarVisible, bind } = useHoverIdleVisibility({ idleMs: 10000, forceVisible: !!selected });

  const cellBase: React.CSSProperties = {
    height: m.rowHeight,
    fontSize: m.fontSize,
    verticalAlign: "middle",
    padding: 0,
    color: "#0f172a",
    fontWeight: 500,
    boxSizing: "border-box",
  };

  const [hover, setHover] = useState<{ r: number; c: number } | null>(null);
  const hoverStyle = (r: number, c: number): React.CSSProperties =>
    hover && hover.r === r && hover.c === c
      ? {
          borderLeft: "1px dashed rgba(15,23,42,0.35)",
          borderRight: "1px dashed rgba(15,23,42,0.35)",
          background: "rgba(15,23,42,0.04)",
        }
      : {};

  return (
    <div
      className="not-prose inline-block font-mono"
      style={{ color: "#0f172a" }}
      onPointerEnter={bind.onPointerEnter}
      onPointerMove={bind.onPointerMove}
      onPointerLeave={bind.onPointerLeave}
      onPointerDown={bind.onPointerDown}
      onDoubleClick={(e) => { e.preventDefault(); e.stopPropagation(); }}
    >
      <table style={{ borderCollapse: "collapse" }} onPointerLeave={() => setHover(null)}>
        <tbody>
          {m.rows.map((row, i) => {
            const baseHover = hover && hover.r === i && hover.c === 0;
            return (
            <tr key={i}>
              <td
                onPointerEnter={() => setHover({ r: i, c: 0 })}
                style={{
                  ...cellBase,
                  width: 44, minWidth: 44,
                  textAlign: "right",
                  paddingRight: 10,
                  borderRight: `${m.dividerThickness}px solid #0f172a`,
                  borderLeft: baseHover ? "1px dashed rgba(15,23,42,0.35)" : undefined,
                  background: baseHover ? "rgba(15,23,42,0.04)" : undefined,
                }}
              >
                <SmartCell cellKey={`${i}:0`} value={isBuilder ? row.b ?? "" : m.base} onChange={(v) => isBuilder ? setValue(i, "b", v) : patch({ base: v })} align="right" placeholder="" />
              </td>
              <td
                onPointerEnter={() => setHover({ r: i, c: 1 })}
                style={{
                  ...cellBase,
                  width: m.colWidth, minWidth: m.colWidth,
                  textAlign: "right",
                  paddingLeft: 14, paddingRight: 14,
                  ...hoverStyle(i, 1),
                  ...(isBuilder ? { borderRight: `${m.dividerThickness}px solid #0f172a` } : {}),
                }}
              >
                <SmartCell cellKey={`${i}:1`} value={row.q} onChange={(v) => setValue(i, "q", v)} align="right" placeholder="" />
              </td>
              <td
                onPointerEnter={() => setHover({ r: i, c: 2 })}
                style={{
                  ...cellBase,
                  width: m.colWidth * 0.9, minWidth: m.colWidth * 0.9,
                  textAlign: "left",
                  paddingLeft: 4,
                  ...hoverStyle(i, 2),
                }}
              >
                {(isBuilder || i > 0) && (
                  <span className="inline-flex items-center gap-2">
                    <span style={{ fontWeight: 700 }}>R</span>
                    <SmartCell cellKey={`${i}:2`} value={row.r} onChange={(v) => setValue(i, "r", v)} align="left" placeholder="" />
                  </span>
                )}
              </td>
            </tr>
            );
          })}
        </tbody>
      </table>


      <AssetBottomToolbar
        visible={toolbarVisible && !board}
        bind={bind}
        actions={[
          { label: "Row", icon: <Plus className="h-3 w-3" />, onClick: addRow },
          { label: "Row", icon: <Minus className="h-3 w-3" />, onClick: delRow, disabled: m.rows.length <= 1, tone: "danger" },
        ]}
      />
    </div>
  );
}

export default BaseConversion;
