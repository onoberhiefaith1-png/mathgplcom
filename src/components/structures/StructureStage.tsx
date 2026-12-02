// Smart Structure Stage — renders a highlighted mathematical structure with
// its OWN asset, never as a spreadsheet.
//
//   Static Layer (retained)   — the teacher's drawing: division bracket,
//     horizontal rules, minus signs, ladder divider, "R" labels, headings,
//     spacing, alignment, sizing. Drawn by the original asset component from
//     the teacher's original attributes. Never regenerated, never flattened
//     into rows/columns, never replaced by a table.
//   Interactive Layer (editable) — only the value cells. Floating Numbers
//     write into these, in place, inside the preserved structure.
//
// Values travel as an `r:c` grid purely as an ADDRESS BOOK; they are pushed
// back into the asset's own attribute shape before rendering, so what the
// student sees is byte-for-byte the layout the teacher created.

import { useCallback, useEffect, useMemo, useRef } from "react";
import { PieBuilder, ProbabilityTreeBuilder } from "@/components/lessonnotes/extensions/visuals/mathBuilders/TreeAndPieBuilders";
import { PlotBuilder } from "@/components/lessonnotes/extensions/visuals/mathBuilders/PlotBuilder";
import { StatsBuilder } from "@/components/lessonnotes/extensions/visuals/mathBuilders/StatsBuilder";
import { ClassificationBuilder } from "@/components/lessonnotes/extensions/visuals/mathBuilders/ClassificationBuilder";
import { SeriesBarsBuilder } from "@/components/lessonnotes/extensions/visuals/mathBuilders/SeriesBarsBuilder";
import { FactorTreeBuilder, MappingBuilder } from "@/components/lessonnotes/extensions/visuals/mathBuilders/RelationshipBuilders";
import { DivisionWorkingBuilder } from "@/components/lessonnotes/extensions/visuals/mathBuilders/DivisionWorkingBuilder";
import { VerticalWorkingBuilder } from "@/components/lessonnotes/extensions/visuals/mathBuilders/VerticalWorkingBuilder";
import { BarBuilder, VennBuilder } from "@/components/lessonnotes/extensions/visuals/mathBuilders/MathBuilderVisuals";
import { LongDivision } from "@/components/lessonnotes/extensions/visuals/arithmetic/LongDivision";
import { DivisionLadder } from "@/components/lessonnotes/extensions/visuals/arithmetic/DivisionLadder";
import { BaseConversion } from "@/components/lessonnotes/extensions/visuals/arithmetic/BaseConversion";
import { PlaceValueChart } from "@/components/lessonnotes/extensions/visuals/arithmetic/PlaceValueChart";
import { attrsWithGrid, structureGridFromObject } from "@/lib/floating/structureGrid";
import { isNumberBaseAddition } from "@/lib/lessonnotes/assets/verticalWorking";

const ASSETS: Record<string, React.ComponentType<{
  attrs: Record<string, unknown>;
  onChange: (patch: Record<string, unknown>) => void;
  selected?: boolean;
  board?: boolean;
}>> = {
  longdivision: LongDivision,
  divisionladder: DivisionLadder,
  primefactorisation: DivisionLadder,
  baseconversion: BaseConversion,
  placevaluechart: PlaceValueChart,
  buildervenn: VennBuilder,
  builderbar: BarBuilder,
  builderpie: PieBuilder,
  builderprobability: ProbabilityTreeBuilder,
  buildervertical: VerticalWorkingBuilder,
  builderdivision: DivisionWorkingBuilder,
  builderplot: PlotBuilder,
  builderstats: StatsBuilder,
  builderclassification: ClassificationBuilder,
  builderseriesbars: SeriesBarsBuilder,
  builderfactortree: FactorTreeBuilder,
  buildermapping: MappingBuilder,
};

export const canRenderStructure = (structureId?: string | null): boolean =>
  !!structureId && !!ASSETS[structureId];

interface Props {
  structureId: string;
  /** The teacher's original attributes — the static layer. */
  structureAttrs: Record<string, any>;
  /** Current values as an `r:c` grid (same addressing as the adapter). */
  cells: string[][];
  /** When false the whole structure is display-only. */
  editable?: boolean;
  /** `r:c` keys that must never change (structure + retained values). */
  lockedKeys?: string[];
  /** Fired once per changed editable cell. */
  onCellChange?: (key: string, value: string) => void;
  /**
   * Editable `r:c` keys in reading order. Used to map the caret's position
   * inside the asset to a cell address, so putting the sensor in a cell
   * activates the floating numbers that belong to that row/column.
   */
  editableKeys?: string[];
  /** Fired when the caret lands inside an editable cell of the structure. */
  onCellFocus?: (key: string) => void;
  /** The board sensor's current cell (`r:c`). Empty number-base-addition
   *  cells stay invisible until this matches them. */
  sensorCell?: string | null;
}

export function StructureStage({
  structureId,
  structureAttrs,
  cells,
  editable = false,
  lockedKeys = [],
  onCellChange,
  editableKeys = [],
  onCellFocus,
  sensorCell = null,
}: Props) {
  const Asset = ASSETS[structureId];
  const hostRef = useRef<HTMLDivElement | null>(null);

  // Static layer + current values, expressed in the asset's own shape.
  const attrs = useMemo(
    () => attrsWithGrid(structureId, structureAttrs ?? {}, cells ?? []),
    [structureId, structureAttrs, cells],
  );

  // Caret → cell address. Each structure asset stamps `data-sb-cell="r:c"`
  // on its own value fields, so the address is explicit (no reliance on DOM
  // ordering). Assets that predate the stamp fall back to reading order.
  const focusRef = useRef(onCellFocus);
  focusRef.current = onCellFocus;
  const keysRef = useRef(editableKeys);
  keysRef.current = editableKeys;
  const lockedRef = useRef(lockedKeys);
  lockedRef.current = lockedKeys;

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !editable) return;
    const resolve = (target: EventTarget | null) => {
      const el = target instanceof HTMLElement
        ? target
        : (target as Node | null)?.parentElement ?? null;
      if (!el) return;
      const stamped = el.closest<HTMLElement>("[data-sb-cell]");
      const stampedKey = stamped?.getAttribute("data-sb-cell") ?? "";
      if (stampedKey) {
        if (lockedRef.current.includes(stampedKey)) return;
        focusRef.current?.(stampedKey);
        return;
      }
      const field = el.closest<HTMLElement>(
        "input, textarea, [contenteditable='true']",
      );
      if (!field) return;
      const fields = Array.from(
        host.querySelectorAll<HTMLElement>("input, textarea, [contenteditable='true']"),
      );
      const idx = fields.indexOf(field);
      const key = idx >= 0 ? keysRef.current[idx] : undefined;
      if (key) focusRef.current?.(key);
    };
    const onFocusIn = (e: Event) => resolve(e.target);
    const onPointer = (e: Event) => {
      resolve(e.target);
      const el = e.target instanceof Element
        ? e.target
        : (e.target as Node | null)?.parentElement ?? null;
      if (el?.closest("[data-sb-cell]")) e.stopPropagation();
    };
    host.addEventListener("focusin", onFocusIn);
    host.addEventListener("pointerdown", onPointer);
    return () => {
      host.removeEventListener("focusin", onFocusIn);
      host.removeEventListener("pointerdown", onPointer);
    };
  }, [editable]);

  // RETAINED = READ-ONLY INK. Structure cells and teacher-retained values are
  // neutralised in place: they still show, but they cannot be focused, typed
  // into, or erased. Everything else stays fully editable.
  const lockedSig = lockedKeys.join("|");
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const locked = new Set(lockedKeys);
    host.querySelectorAll<HTMLElement>("[data-sb-cell]").forEach((el) => {
      const key = el.getAttribute("data-sb-cell") ?? "";
      const isLocked = locked.has(key);
      el.dataset.sbLocked = isLocked ? "1" : "0";
      el.style.pointerEvents = isLocked ? "none" : "";
      if (isLocked) el.setAttribute("tabindex", "-1");
      else el.removeAttribute("tabindex");
      if (el instanceof HTMLButtonElement) el.disabled = isLocked;
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        el.readOnly = isLocked;
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lockedSig, attrs, editable]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    host.querySelectorAll<HTMLElement>("[data-sb-cell]").forEach((el) => {
      const key = el.getAttribute("data-sb-cell") ?? "";
      if (sensorCell && key === sensorCell) el.setAttribute("data-sb-sensor", "1");
      else el.removeAttribute("data-sb-sensor");
    });
  }, [sensorCell, attrs, cells, editable]);


  const handleChange = useCallback(
    (patch: Record<string, unknown>) => {
      if (!editable || !onCellChange) return;
      const merged = { ...attrs, ...patch };
      const next = structureGridFromObject({
        objId: "stage",
        nodeType: structureId,
        family: "table" as any,
        label: "",
        attrs: merged,
        afterLine: 0,
      });
      if (!next) return;
      const locked = new Set(lockedKeys);
      // ONE CELL AT A TIME. A structure is filled by hand, value by value —
      // never in bulk. Any patch that would change more than one cell is a
      // self-normalising / migrating patch from the asset, not a teacher
      // edit, and is ignored so the answer can never appear by itself.
      const changes: { key: string; value: string }[] = [];
      for (let r = 0; r < next.rows; r++) {
        for (let c = 0; c < next.cols; c++) {
          const key = `${r}:${c}`;
          if (locked.has(key)) continue;
          const before = String(cells?.[r]?.[c] ?? "");
          const after = String(next.cells?.[r]?.[c] ?? "");
          if (before !== after) changes.push({ key, value: after });
        }
      }
      if (changes.length !== 1) return;
      onCellChange(changes[0].key, changes[0].value);
    },
    [attrs, cells, editable, lockedKeys, onCellChange, structureId],
  );

  if (!Asset) return null;

  return (
    <div
      ref={hostRef}
      data-sb-structure={structureId}
      data-nba-board={isNumberBaseAddition(structureAttrs) ? "1" : undefined}
      className={[
        structureId.startsWith("builder") ? "not-prose block w-full max-w-2xl" : "not-prose inline-block",
        typeof attrs.mathBuilder === "string" ? "math-builder-paper" : "",
      ].filter(Boolean).join(" ")}
      style={editable ? undefined : { pointerEvents: "none", opacity: 0.98 }}
    >
      <Asset attrs={attrs} onChange={handleChange} board selected={false} />
    </div>
  );

}

