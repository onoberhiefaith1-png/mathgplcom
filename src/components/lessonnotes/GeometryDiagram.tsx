// GeometryDiagram — pure SVG renderer for a GeometryScene. Built from
// mathematical objects (points, segments, circles, arcs, angles, labels)
// so the diagram is always editable — never a raster image, never ASCII.

import { useMemo } from "react";
import type {
  GeometryScene,
  GeoAngle,
  GeoObject,
  GeoPoint,
  SceneDiff,
} from "@/lib/geometry/scene";
import { pointById } from "@/lib/geometry/scene";
import { attachedTextParts } from "@/lib/geometry/diagramPuzzle";
import { regionEdgesToPath } from "@/lib/geometry/editor/boundary";
import { labelCenter, normalizeRotation } from "@/lib/geometry/textRotation";
import { readMap } from "@/lib/geometry/map/model";

interface Props {
  scene: GeometryScene;
  /** Draw a subset while retaining the scene's construction references. */
  visibleIds?: ReadonlySet<string>;
  /** Optional diff — IDs in these sets get a highlight in the preview. */
  diff?: SceneDiff;
  /** When true, render at 1.4x for the right-hand AI preview panel. */
  large?: boolean;
  className?: string;
  /** Force a specific display size (used by the framed NodeView). */
  explicitWidth?: number;
  explicitHeight?: number;
  /**
   * Default ink for every object that has no explicit colour. Defaults to the
   * lesson-note dark ink; the Smartboard passes its current writing colour so
   * the diagram reads as if drawn straight onto the board.
   */
  stroke?: string;
  /**
   * Minimum logical view size. The Smartboard's transparent drawing layer
   * passes its measured workspace so the drawing area spans the whole board
   * even when the scene itself is still small.
   */
  minViewW?: number;
  minViewH?: number;
  /**
   * ONE AUTHORITATIVE FRAME. When the live 2D canvas owns the coordinate
   * system (the region between the barriers), it passes its exact viewBox
   * here. The renderer then must NOT compute its own frame, otherwise the
   * painted figure and the click layer sit in two different systems and every
   * new line lands offset from the clicked points.
   */
  frameW?: number;
  frameH?: number;
  frameMinX?: number;
  frameMinY?: number;
  /**
   * Draw hidden points as faint "ghost" markers instead of omitting them.
   * The live editing canvas turns this on so a teacher can still see, select
   * and un-hide construction points that the clean-up pass hid.
   */
  /** Crop empty notebook canvas and strengthen ink for projection. */
  presentation?: boolean;
  /** Crop empty notebook canvas but keep normal lesson-note ink weight. */
  crop?: boolean;
  /**
   * Review highlighting: object ids drawn in the review accent. Used by the
   * Smartboard's Review Properties panel — never by the editing canvas.
   */
  highlightIds?: string[];
  /**
   * Read-only object picking. When supplied, an invisible hit layer is drawn
   * over the same geometry so clicking reports the object's stable id.
   */
  onPickObject?: (id: string, field?: string) => void;
  /**
   * Fine-grained picking for the Diagram Puzzle cutter: every attached text
   * (lengths, angle values, point letters), each angle at a shared vertex,
   * curves and shapes get their own target. `field` names the attached text.
   */
  pickParts?: boolean;
  /**
   * Board zoom. The whole figure — geometry, labels and ink weight — grows or
   * shrinks by this factor while keeping its exact proportions, so zooming the
   * Smartboard scales the diagram just like it scales the writing.
   */
  zoom?: number;
}


const STROKE = "#1f1f24";
const ACCENT_ADD = "#10b981";
const ACCENT_CHG = "#f59e0b";
const ACCENT_DEL = "#ef4444";
/** Review Properties highlight — teacher-authored relationship focus. */
const ACCENT_REVIEW = "#2563eb";
const LABEL_FONT = "'Times New Roman', Georgia, serif";
const TEXT_INK_PROPS = {
  fontWeight: 400,
  stroke: "none",
  strokeWidth: 0,
  paintOrder: "normal" as const,
};

function renderParallelChevrons(
  out: React.ReactNode[],
  mx: number, my: number,
  dx: number, dy: number, len: number,
  nx: number, ny: number,
  count: number, color: string, sw: number,
) {
  const ux = dx / len, uy = dy / len;
  const spacing = 4;
  for (let i = 0; i < count; i++) {
    const offset = (i - (count - 1) / 2) * spacing;
    const cx = mx + ux * offset;
    const cy = my + uy * offset;
    out.push(
      <polyline
        key={`pa${i}`}
        points={`${cx - ux * 4 - nx * 3},${cy - uy * 4 - ny * 3} ${cx + ux * 4},${cy + uy * 4} ${cx - ux * 4 + nx * 3},${cy - uy * 4 + ny * 3}`}
        fill="none" stroke={color} strokeWidth={sw}
      />,
    );
  }
}

/**
 * Shared coordinate system for the diagram and its interaction layer.
 * Both must use the same viewBox W/H and translate(-minX,-minY) so that
 * pointer positions map to the exact rendered coordinates.
 */
export function computeSceneViewBox(scene: GeometryScene, pad = 24) {
  const ext = computeSceneExtent(scene);
  const minX = Math.min(0, ext.minX);
  const minY = Math.min(0, ext.minY);
  const maxX = Math.max(scene.bounds.width ?? 360, ext.maxX);
  const maxY = Math.max(scene.bounds.height ?? 240, ext.maxY);
  const W = (maxX - minX) + pad * 2;
  const H = (maxY - minY) + pad * 2;
  return { minX, minY, maxX, maxY, W, H, pad };
}

export function GeometryDiagram({ scene, diff, large, className, explicitWidth, explicitHeight, stroke, minViewW, minViewH, presentation = false, crop = false, highlightIds, onPickObject, pickParts = false, zoom, frameW, frameH, frameMinX, frameMinY, visibleIds }: Props) {
  const baseStroke = stroke ?? STROKE;
  const pad = 24;
  // A supplied frame is authoritative: the caller (the live 2D canvas) already
  // owns the coordinate system and the click layer reads the very same numbers.
  const framed = Number.isFinite(frameW) && Number.isFinite(frameH) && (frameW as number) > 0 && (frameH as number) > 0;
  const cropped = !framed && (presentation || crop);
  // Grow the viewBox to fit any object that extends past scene.bounds so
  // nothing gets clipped — the whole lesson note is the drawing paper.
  const vb = computeSceneViewBox(scene, pad);
  const occupied = computeSceneExtent(scene);
  const minX = framed ? (frameMinX ?? 0) : cropped ? occupied.minX : vb.minX;
  const minY = framed ? (frameMinY ?? 0) : cropped ? occupied.minY : vb.minY;
  const occupiedW = Math.max(1, occupied.maxX - occupied.minX);
  const occupiedH = Math.max(1, occupied.maxY - occupied.minY);
  const W = framed ? (frameW as number) : cropped ? occupiedW + pad * 2 : Math.max(vb.W, minViewW ?? 0);
  const H = framed ? (frameH as number) : cropped ? occupiedH + pad * 2 : Math.max(vb.H, minViewH ?? 0);
  // Smartboard geometry keeps the same natural proportion as the lesson note.
  // Presentation changes the ink weight, not the figure's dimensions.
  const baseW = explicitWidth ?? (large ? Math.min(W * 1.4, 720) : Math.min(W, 520));
  const baseH = explicitHeight ?? (baseW / W) * H;
  // Board zoom multiplies width AND height by the same factor, so the figure
  // keeps its dimensions exactly and never distorts.
  const zoomFactor = Number.isFinite(zoom) && (zoom as number) > 0 ? (zoom as number) : 1;
  const displayW = baseW * zoomFactor;
  const displayH = baseH * zoomFactor;

  // Examination-textbook ink: the figure must never look heavier than the
  // numbers beside it. The SVG is scaled to fit, which would multiply the
  // stroke, so the weight is divided back out to land at ~1.1px on screen.
  // Ink weight is computed at the UNZOOMED scale so strokes grow with zoom.
  const displayScale = W > 0 ? baseW / W : 1;
  const inkWeight = (presentation ? 2 : 1.1) / (displayScale || 1);

  const highlight = useMemo(
    () => new Set((highlightIds ?? []).filter(Boolean)),
    [highlightIds],
  );

  // Colour belongs to the geometry object, not to the text on it: the stored
  // review colours are keyed by stable object id.
  const objectColors = useMemo(() => readMap(scene).colors ?? {}, [scene]);

  // COLOUR CODING LAW: authored Geometry Map colours are interaction metadata,
  // not the diagram's resting ink. They appear only while that object is part
  // of the current review highlight; an untouched lesson-note/board diagram
  // always uses its ordinary writing colour.
  const colourOf = (id: string): string => {
    const own = objectColors[id];
    if (highlight.has(id)) return own ?? ACCENT_REVIEW;
    if (!diff) return baseStroke;
    if (diff.added.has(id)) return ACCENT_ADD;
    if (diff.changed.has(id)) return ACCENT_CHG;
    if (diff.removed.has(id)) return ACCENT_DEL;
    return baseStroke;
  };

  const originPad = pad; // objects rendered with local pad; wrapper <g> translates
  const translateX = cropped ? pad - minX : -minX;
  const translateY = cropped ? pad - minY : -minY;


  const elements = useMemo(() => {
    const out: React.ReactNode[] = [];
    const weightFor = (id: string) => (highlight.has(id) ? inkWeight * 1.9 : inkWeight);
    for (const o of scene.objects) {
      if (o.type !== "region" || (visibleIds && !visibleIds.has(o.id))) continue;
      const node = renderObject(o, scene, colourOf(o.id), originPad, inkWeight);
      if (node) out.push(node);
    }
    for (const o of scene.objects) {
      if (o.type === "region" || (visibleIds && !visibleIds.has(o.id))) continue;
      const ownerId =
        o.type === "label" && (o as { ownerId?: string }).ownerId
          ? (o as { ownerId?: string }).ownerId!
          : o.id;
      const c = colourOf(ownerId);
      // A hidden point is HIDDEN — never a faint ghost mark. Translucent
      // stand-ins were the source of the leftover slash/line artifacts seen
      // after deleting, moving or hiding an object.
      if (o.type === "point" && (o as GeoPoint).hidden) continue;

      const node = renderObject(o, scene, c, originPad, weightFor(ownerId));
      if (node) out.push(node);
    }
    return out;
  }, [scene, diff, originPad, baseStroke, inkWeight, highlight, objectColors, visibleIds]);

  // Review halo: a soft glow behind every highlighted object so a lit angle or
  // side reads instantly from the back of the classroom. The glow keeps the
  // object's authored colour so the relationship key and figure always agree.
  const halo = useMemo(() => {
    if (highlight.size === 0) return null;
    const out: React.ReactNode[] = [];
    for (const o of scene.objects) {
      if (!highlight.has(o.id)) continue;
      const node = renderObject(o, scene, colourOf(o.id), originPad, inkWeight * 4.5);
      if (node) out.push(<g key={`halo-${o.id}`} opacity={0.22}>{node}</g>);
    }
    return out;
  }, [scene, highlight, originPad, inkWeight, objectColors]);

  const hits = useMemo(() => {
    if (!onPickObject) return null;
    return pickParts
      ? buildPartHitLayer(scene, originPad, inkWeight, onPickObject)
      : buildHitLayer(scene, originPad, inkWeight, onPickObject);
  }, [scene, originPad, inkWeight, onPickObject, pickParts]);

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      width={displayW}
      height={displayH}
      preserveAspectRatio="xMidYMid meet"
      className={className}
      style={{ background: "transparent", overflow: "visible" }}
    >
      <g transform={`translate(${translateX}, ${translateY})`}>
        {halo}
        {elements}
        {hits}
      </g>
    </svg>
  );
}

/**
 * Invisible click targets over the SAME objects the figure already draws, each
 * carrying its stable object id. Read-only surfaces (Smartboard review) use
 * this to pick geometry without a second geometry engine.
 */
function buildHitLayer(
  scene: GeometryScene,
  pad: number,
  ink: number,
  onPick: (id: string) => void,
): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const grab = Math.max(6, ink * 6);
  const common = (id: string) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.stopPropagation();
      onPick(id);
    },
    style: { pointerEvents: "all" as const },
  });

  // Points last (drawn on top) so a vertex wins over the sides through it.
  const ordered = [...scene.objects].sort((a, b) => rank(a.type) - rank(b.type));
  for (const o of ordered) {
    switch (o.type) {
      case "segment":
      case "line":
      case "ray": {
        const a = pointById(scene, (o as GeoSegmentLike).a);
        const b = pointById(scene, (o as GeoSegmentLike).b);
        if (!a || !b) break;
        out.push(
          <line
            key={`hit-${o.id}`}
            x1={a.x + pad} y1={a.y + pad} x2={b.x + pad} y2={b.y + pad}
            stroke="transparent" strokeWidth={grab * 1.6} strokeLinecap="round"
            {...common(o.id)}
          />,
        );
        break;
      }
      case "circle":
      case "arc": {
        const c = pointById(scene, (o as { center: string }).center);
        const r = (o as { r: number }).r;
        if (!c || !(r > 0)) break;
        out.push(
          <circle
            key={`hit-${o.id}`}
            cx={c.x + pad} cy={c.y + pad} r={r}
            fill="none" stroke="transparent" strokeWidth={grab * 1.6}
            {...common(o.id)}
          />,
        );
        break;
      }
      case "angle": {
        const v = pointById(scene, (o as { vertex: string }).vertex);
        if (!v) break;
        const r = ((o as { arcRadius?: number }).arcRadius ?? 18) + grab;
        out.push(
          <circle
            key={`hit-${o.id}`}
            cx={v.x + pad} cy={v.y + pad} r={r}
            fill="transparent" stroke="none"
            {...common(o.id)}
          />,
        );
        break;
      }
      case "region": {
        const reg = o as { boundary: string[]; edges?: never };
        const path = regionEdgesToPath(scene, reg.boundary, reg.edges, pad);

        if (!path) break;
        out.push(
          <path key={`hit-${o.id}`} d={path} fill="transparent" stroke="none" {...common(o.id)} />,
        );
        break;
      }
      case "label": {
        const l = o as { x: number; y: number; fontSize?: number };
        const s = (l.fontSize ?? 13) + grab;
        out.push(
          <rect
            key={`hit-${o.id}`}
            x={l.x + pad - s} y={l.y + pad - s} width={s * 2} height={s * 2}
            fill="transparent" stroke="none"
            {...common(o.id)}
          />,
        );
        break;
      }
      case "point": {
        const p = o as GeoPoint;
        if (p.hidden) break;
        out.push(
          <circle
            key={`hit-${o.id}`}
            cx={p.x + pad} cy={p.y + pad} r={Math.max(grab, (p.size ?? 2.6) + grab)}
            fill="transparent" stroke="none"
            {...common(o.id)}
          />,
        );
        break;
      }
      default:
        break;
    }
  }
  return out;
}

type GeoSegmentLike = { a: string; b: string };

/** Pie-slice hit area of one angle, so two angles at one vertex stay separate. */
function angleSectorPath(scene: GeometryScene, o: GeoAngle, pad: number, radius: number): string | null {
  const v = pointById(scene, o.vertex);
  const a = pointById(scene, o.a);
  const b = pointById(scene, o.b);
  if (!v || !a || !b) return null;
  const start = Math.atan2(a.y - v.y, a.x - v.x);
  let sweep = Math.atan2(b.y - v.y, b.x - v.x) - start;
  while (sweep <= -Math.PI) sweep += 2 * Math.PI;
  while (sweep > Math.PI) sweep -= 2 * Math.PI;
  if (o.reflex) sweep = sweep > 0 ? sweep - 2 * Math.PI : sweep + 2 * Math.PI;
  const cx = v.x + pad, cy = v.y + pad;
  const x1 = cx + Math.cos(start) * radius, y1 = cy + Math.sin(start) * radius;
  const x2 = cx + Math.cos(start + sweep) * radius, y2 = cy + Math.sin(start + sweep) * radius;
  const large = Math.abs(sweep) > Math.PI ? 1 : 0;
  return `M ${cx} ${cy} L ${x1} ${y1} A ${radius} ${radius} 0 ${large} ${sweep > 0 ? 1 : 0} ${x2} ${y2} Z`;
}

/**
 * Hit layer for cutting a diagram into puzzle pieces. Order matters: later
 * targets sit on top, so small things (points, letters, lengths) always win
 * over the large areas around them, and a line wins over the angle wedge or
 * label box it passes through. That is what makes a short north line at a
 * vertex, a right-angle mark beside a bearing arc, or a length chip cuttable.
 */
function buildPartHitLayer(
  scene: GeometryScene,
  pad: number,
  ink: number,
  onPick: (id: string, field?: string) => void,
): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const grab = Math.max(6, ink * 6);
  const common = (id: string, field?: string) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.stopPropagation();
      onPick(id, field);
    },
    style: { pointerEvents: "all" as const, cursor: "pointer" },
  });
  const textBox = (key: string, x: number, y: number, text: string, size: number, id: string, field?: string) => {
    const w = Math.max(16, text.length * size * 0.62) + 8;
    const h = size + 10;
    out.push(<rect key={key} x={x + pad - w / 2} y={y + pad - size * 0.35 - h / 2} width={w} height={h}
      fill="transparent" stroke="none" {...common(id, field)} />);
  };
  const layer = (o: GeoObject): number => {
    switch (o.type) {
      case "region": return 0;
      case "polygon": return 1;
      case "circle": case "arc": case "curve": return 2;
      case "angle": return 3;
      case "label": return 4;
      case "segment": case "line": case "ray": return 5;
      default: return 7; // points
    }
  };
  const ordered = [...scene.objects].sort((a, b) => layer(a) - layer(b));
  const texts: React.ReactNode[] = [];
  for (const o of ordered) {
    switch (o.type) {
      case "region": {
        const path = regionEdgesToPath(scene, o.boundary, o.edges, pad);
        if (path) out.push(<path key={`hit-${o.id}`} d={path} fill="transparent" stroke="none" {...common(o.id)} />);
        break;
      }
      case "polygon": {
        const pts = o.points.map((id) => pointById(scene, id)).filter((p): p is GeoPoint => !!p);
        if (pts.length < 2) break;
        out.push(<polygon key={`hit-${o.id}`} points={pts.map((p) => `${p.x + pad},${p.y + pad}`).join(" ")}
          fill="transparent" stroke="transparent" strokeWidth={grab * 1.6} {...common(o.id)} />);
        break;
      }
      case "circle":
      case "arc": {
        const c = pointById(scene, o.center);
        if (!c || !(o.r > 0)) break;
        out.push(<circle key={`hit-${o.id}`} cx={c.x + pad} cy={c.y + pad} r={o.r}
          fill="none" stroke="transparent" strokeWidth={grab * 1.6} {...common(o.id)} />);
        break;
      }
      case "curve": {
        const ids = o.a && o.mid && o.b ? [o.a, o.mid, o.b] : o.points ?? [];
        const pts = ids.map((id) => pointById(scene, id)).filter((p): p is GeoPoint => !!p);
        if (pts.length < 2) break;
        let d: string;
        if (o.a && o.mid && o.b && pts.length === 3) {
          const [pa, pm, pb] = pts;
          d = `M ${pa.x + pad} ${pa.y + pad} Q ${2 * pm.x - (pa.x + pb.x) / 2 + pad} ${2 * pm.y - (pa.y + pb.y) / 2 + pad} ${pb.x + pad} ${pb.y + pad}`;
        } else {
          d = catmullRomPath(pts.map((p) => ({ x: p.x + pad, y: p.y + pad })));
        }
        out.push(<path key={`hit-${o.id}`} d={d} fill="none" stroke="transparent" strokeWidth={grab * 1.6}
          strokeLinecap="round" {...common(o.id)} />);
        break;
      }
      case "angle": {
        const d = angleSectorPath(scene, o, pad, (o.arcRadius ?? 18) + grab);
        if (d) out.push(<path key={`hit-${o.id}`} d={d} fill="transparent" stroke="none" {...common(o.id)} />);
        break;
      }
      case "label": {
        if (!o.text?.trim()) break;
        textBox(`hit-${o.id}`, o.x, o.y, o.text, o.fontSize ?? 13, o.id);
        break;
      }
      case "segment":
      case "line":
      case "ray": {
        const a = pointById(scene, o.a);
        const b = pointById(scene, o.b);
        if (!a || !b) break;
        out.push(<line key={`hit-${o.id}`} x1={a.x + pad} y1={a.y + pad} x2={b.x + pad} y2={b.y + pad}
          stroke="transparent" strokeWidth={grab * 1.6} strokeLinecap="butt" {...common(o.id)} />);
        break;
      }
      case "point": {
        if (o.hidden) break;
        out.push(<circle key={`hit-${o.id}`} cx={o.x + pad} cy={o.y + pad} r={Math.max(grab, (o.size ?? 2.6) + grab * 0.8)}
          fill="transparent" stroke="none" {...common(o.id)} />);
        break;
      }
    }
    // Attached text sits above every shape so it can always be cut alone.
    const before = out.length;
    for (const part of attachedTextParts(scene, o)) {
      textBox(`hit-${o.id}-${part.field}`, part.x, part.y, part.text, part.fontSize, o.id, part.field);
    }
    texts.push(...out.splice(before));
  }
  const points = out.filter((node) => {
    const key = (node as React.ReactElement).key as string;
    return scene.objects.some((o) => o.type === "point" && key === `hit-${o.id}`);
  });
  return [...out.filter((node) => !points.includes(node)), ...texts, ...points];
}

function rank(type: string): number {
  if (type === "region") return 0;
  if (type === "circle" || type === "arc" || type === "curve") return 1;
  if (type === "segment" || type === "line" || type === "ray") return 2;
  if (type === "angle") return 3;
  if (type === "label") return 4;
  return 5; // point
}



function computeSceneExtent(scene: GeometryScene): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  const consider = (x: number, y: number) => {
    if (x < minX) minX = x; if (y < minY) minY = y;
    if (x > maxX) maxX = x; if (y > maxY) maxY = y;
  };
  for (const o of scene.objects) {
    if (o.type === "point") consider(o.x, o.y);
    else if (o.type === "label") consider(o.x, o.y);
    else if (o.type === "circle" || o.type === "arc") {
      const c = pointById(scene, o.center);
      if (c) { consider(c.x - o.r, c.y - o.r); consider(c.x + o.r, c.y + o.r); }
    }
  }
  if (![minX, minY, maxX, maxY].every(Number.isFinite)) {
    return { minX: 0, minY: 0, maxX: scene.bounds.width ?? 360, maxY: scene.bounds.height ?? 240 };
  }
  return { minX, minY, maxX, maxY };
}


function renderObject(
  o: GeoObject,
  scene: GeometryScene,
  stroke: string,
  pad: number,
  ink = 1.1,
): React.ReactNode {
  /** Construction lines. */
  const sw = ink;
  /** Ticks, angle arcs and parallel chevrons sit one step lighter. */
  const swMark = Math.max(0.5, ink * 0.85);
  switch (o.type) {
    case "point": {
      const p = o as GeoPoint;
      if (p.hidden) return null;
      const x = p.x + pad;
      const y = p.y + pad;
      const labelDx = p.labelOffset?.dx ?? 6;
      const labelDy = p.labelOffset?.dy ?? -6;
      const color = p.color ?? stroke;
      const r = p.size ?? 2.6;
      return (
        <g key={p.id}>
          <circle cx={x} cy={y} r={r} fill={color} />
          {p.label && (
            <text
              {...TEXT_INK_PROPS}
              x={x + labelDx}
              y={y + labelDy}
              fontFamily={LABEL_FONT}
              fontStyle="italic"
              fontSize={p.labelFontSize ?? 14}
              fill={color}
            >
              {p.label}
            </text>
          )}
        </g>
      );
    }
    case "segment": {
      const a = pointById(scene, o.a);
      const b = pointById(scene, o.b);
      if (!a || !b) return null;
      const x1 = a.x + pad, y1 = a.y + pad, x2 = b.x + pad, y2 = b.y + pad;
      const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
      const dx = x2 - x1, dy = y2 - y1;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len, ny = dx / len;
      const color = (o as any).color ?? stroke;
      const dashArr =
        o.dashed === true ? "4 3"
          : o.dashed === "dotted" ? "1 3"
          : undefined;
      const marks: React.ReactNode[] = [];
      // Equality ticks (perpendicular strokes)
      const eqCount = o.marks === "tick" ? 1
        : o.marks === "double" ? 2
        : o.marks === "triple" ? 3
        : o.marks === "quadruple" ? 4 : 0;
      if (eqCount > 0) {
        const spacing = 4;
        for (let i = 0; i < eqCount; i++) {
          const offset = (i - (eqCount - 1) / 2) * spacing;
          const cx = mx + (dx / len) * offset;
          const cy = my + (dy / len) * offset;
          marks.push(
            <line key={`m${i}`}
              x1={cx + nx * 5} y1={cy + ny * 5}
              x2={cx - nx * 5} y2={cy - ny * 5}
              stroke={color} strokeWidth={sw}
            />,
          );
        }
      }
      if (o.marks === "right") {
        const s = 9;
        const ux = dx / len, uy = dy / len;
        const p1x = x1 + ux * s, p1y = y1 + uy * s;
        const p2x = p1x + nx * s, p2y = p1y + ny * s;
        const p3x = x1 + nx * s, p3y = y1 + ny * s;
        marks.push(
          <polyline key="rt"
            points={`${p1x},${p1y} ${p2x},${p2y} ${p3x},${p3y}`}
            fill="none" stroke={color} strokeWidth={sw}
          />,
        );
      }
      // Legacy parallel marks via `marks`
      if (o.marks === "parallel" || o.marks === "double-parallel" || o.marks === "triple-parallel") {
        const count = o.marks === "parallel" ? 1 : o.marks === "double-parallel" ? 2 : 3;
        renderParallelChevrons(marks, mx, my, dx, dy, len, nx, ny, count, color, swMark);
      }
      // New independent parallel-marks
      const parGroup = (o as any).parallelMarks as number | undefined;
      if (parGroup && parGroup > 0) {
        renderParallelChevrons(marks, mx, my, dx, dy, len, nx, ny, parGroup, color, swMark);
      }
      // Arrows
      const arrow = (o as any).arrow as "none" | "start" | "end" | "both" | undefined;
      const arrowNodes: React.ReactNode[] = [];
      if (arrow && arrow !== "none") {
        const ux = dx / len, uy = dy / len;
        const size = 8;
        if (arrow === "end" || arrow === "both") {
          arrowNodes.push(
            <polyline key="ah-e"
              points={`${x2 - ux * size + nx * size * 0.55},${y2 - uy * size + ny * size * 0.55} ${x2},${y2} ${x2 - ux * size - nx * size * 0.55},${y2 - uy * size - ny * size * 0.55}`}
              fill="none" stroke={color} strokeWidth={sw} strokeLinejoin="round"
            />,
          );
        }
        if (arrow === "start" || arrow === "both") {
          arrowNodes.push(
            <polyline key="ah-s"
              points={`${x1 + ux * size + nx * size * 0.55},${y1 + uy * size + ny * size * 0.55} ${x1},${y1} ${x1 + ux * size - nx * size * 0.55},${y1 + uy * size - ny * size * 0.55}`}
              fill="none" stroke={color} strokeWidth={sw} strokeLinejoin="round"
            />,
          );
        }
      }
      // Label position
      const lblOff = (o as any).labelOffset as { dx: number; dy: number } | undefined;
      const lblX = lblOff ? mx + lblOff.dx : mx + nx * 14;
      const lblY = lblOff ? my + lblOff.dy : my + ny * 14;
      // Distance (preferred) or legacy length
      const distText = (o as any).distance ?? o.length;
      const distOff = (o as any).distanceOffset as { dx: number; dy: number } | undefined;
      const distX = distOff ? mx + distOff.dx : mx - nx * 14;
      const distY = distOff ? my + distOff.dy : my - ny * 14;
      // Diagram-attached text (right-hand Add Text tool)
      const lineText = (o as any).lineText as string | undefined;
      const ltOff = (o as any).lineTextOffset as { dx: number; dy: number } | undefined;
      const ltX = ltOff ? mx + ltOff.dx : mx + nx * 28;
      const ltY = ltOff ? my + ltOff.dy : my + ny * 28;
      const lineAngleDeg = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
      const uprightDeg = (() => {
        const norm = (lineAngleDeg + 360) % 360;
        return norm > 90 && norm < 270 ? lineAngleDeg + 180 : lineAngleDeg;
      })();
      return (
        <g key={o.id}>
          <line
            x1={x1} y1={y1} x2={x2} y2={y2}
            stroke={color} strokeWidth={sw}
            strokeDasharray={dashArr}
            strokeLinecap="round"
          />
          {arrowNodes}
          {marks}
          {o.label && (
            <text x={lblX} y={lblY}
              {...TEXT_INK_PROPS}
              fontFamily={LABEL_FONT} fontSize={13}
              fill={color} textAnchor="middle"
              transform={
                (o as any).labelRotate
                  ? `rotate(${((Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI + 360) % 360 > 90 &&
                      ((Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI + 360) % 360 < 270
                        ? (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI + 180
                        : (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI
                    } ${lblX} ${lblY})`
                  : undefined
              }
            >
              {o.label}
            </text>
          )}
          {distText && (
            <text x={distX} y={distY}
              {...TEXT_INK_PROPS}
              fontFamily={LABEL_FONT} fontSize={(o as any).distanceFontSize ?? 12}
              fill={(o as any).distanceColor ?? color} textAnchor="middle"
            >
              {distText}
            </text>
          )}
          {lineText && (
            <text x={ltX} y={ltY}
              {...TEXT_INK_PROPS}
              fontFamily={LABEL_FONT} fontSize={(o as any).lineTextFontSize ?? 13}
              fill={(o as any).lineTextColor ?? color} textAnchor="middle"
              transform={`rotate(${uprightDeg} ${ltX} ${ltY})`}
            >
              {lineText}
            </text>
          )}
        </g>
      );
    }
    case "line":
    case "ray": {
      const a = pointById(scene, o.a);
      const b = pointById(scene, o.b);
      if (!a || !b) return null;
      const dx = b.x - a.x, dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len, uy = dy / len;
      const big = 2000;
      const x1 = a.x + pad - (o.type === "line" ? ux * big : 0);
      const y1 = a.y + pad - (o.type === "line" ? uy * big : 0);
      const x2 = b.x + pad + ux * big;
      const y2 = b.y + pad + uy * big;
      return (
        <line
          key={o.id}
          x1={x1} y1={y1} x2={x2} y2={y2}
          stroke={stroke} strokeWidth={sw}
          strokeDasharray={o.dashed ? "4 3" : undefined}
        />
      );
    }
    case "circle": {
      const c = pointById(scene, o.center);
      if (!c) return null;
      return (
        <g key={o.id}>
          <circle
            cx={c.x + pad} cy={c.y + pad} r={o.r}
            fill={o.fill ?? "none"} fillOpacity={o.fill ? (o.fillOpacity ?? 0.2) : undefined}
            stroke={stroke} strokeWidth={sw}
            strokeDasharray={o.dashed ? "4 3" : undefined}
          />
          {o.label && (
            <text
              {...TEXT_INK_PROPS}
              x={c.x + pad + o.r + 4} y={c.y + pad - o.r - 4}
              fontFamily={LABEL_FONT} fontSize={13} fill={stroke}
            >
              {o.label}
            </text>
          )}
        </g>
      );
    }

    case "arc": {
      const c = pointById(scene, o.center);
      if (!c) return null;
      const cx = c.x + pad, cy = c.y + pad;
      const a1 = (o.from * Math.PI) / 180;
      const a2 = (o.to * Math.PI) / 180;
      const x1 = cx + Math.cos(a1) * o.r;
      const y1 = cy - Math.sin(a1) * o.r;
      const x2 = cx + Math.cos(a2) * o.r;
      const y2 = cy - Math.sin(a2) * o.r;
      // Draw the CCW-in-math sweep from `from` to `to`. In SVG's y-down
      // coordinate system, CCW-math corresponds to sweep-flag=0.
      let delta = o.to - o.from;
      while (delta <= 0) delta += 360;
      while (delta > 360) delta -= 360;
      const large = delta > 180 ? 1 : 0;
      const sweep = 0;
      // A filled arc is a pie sector: the boundary includes the two radii.
      const arc = `A ${o.r} ${o.r} 0 ${large} ${sweep} ${x2} ${y2}`;
      const d = o.fill ? `M ${cx} ${cy} L ${x1} ${y1} ${arc} Z` : `M ${x1} ${y1} ${arc}`;
      return (
        <path
          key={o.id}
          d={d}
          fill={o.fill ?? "none"} fillOpacity={o.fill ? (o.fillOpacity ?? 0.2) : undefined}
          stroke={stroke} strokeWidth={sw}
          strokeDasharray={o.dashed ? "4 3" : undefined}
        />
      );

    }
    case "curve": {
      let d = "";
      if (o.a && o.mid && o.b) {
        // Legacy 3-point quadratic Bezier: (a, mid, b). Control point is
        // chosen so the curve passes through mid: C = 2*mid - (a + b) / 2.
        const pts = [o.a, o.mid, o.b]
          .map((id) => pointById(scene, id))
          .filter((p): p is GeoPoint => !!p);
        if (pts.length < 3) return null;
        const [pa, pm, pb] = pts;
        const cx = 2 * pm.x - (pa.x + pb.x) / 2;
        const cy = 2 * pm.y - (pa.y + pb.y) / 2;
        d = `M ${pa.x + pad} ${pa.y + pad} Q ${cx + pad} ${cy + pad} ${pb.x + pad} ${pb.y + pad}`;
      } else {
        const pts = (o.points ?? [])
          .map((id) => pointById(scene, id))
          .filter((p): p is GeoPoint => !!p);
        if (pts.length < 2) return null;
        d = catmullRomPath(pts.map((p) => ({ x: p.x + pad, y: p.y + pad })));
      }
      return (
        <path
          key={o.id}
          d={d}
          fill={(o as any).fill ?? "none"}
          fillOpacity={(o as any).fill ? ((o as any).fillOpacity ?? 0.2) : undefined}
          stroke={(o as any).color ?? stroke} strokeWidth={sw}
          strokeDasharray={o.dashed ? "4 3" : undefined}
          strokeLinecap="round"
        />
      );

    }

    case "angle": {
      const v = pointById(scene, o.vertex);
      const a = pointById(scene, o.a);
      const b = pointById(scene, o.b);
      if (!v || !a || !b) return null;
      const cx = v.x + pad, cy = v.y + pad;
      const a1 = Math.atan2(-(a.y - v.y), a.x - v.x);
      const a2 = Math.atan2(-(b.y - v.y), b.x - v.x);
      const r = (o as any).arcRadius ?? 18;
      const markStroke = (o as any).markerColor ?? stroke;
      if (o.marker === "right") {
        const u1x = Math.cos(a1), u1y = -Math.sin(a1);
        const u2x = Math.cos(a2), u2y = -Math.sin(a2);
        const s = Math.max(6, r * 0.66);
        return (
          <polyline
            key={o.id}
            points={`${cx + u1x * s},${cy + u1y * s} ${cx + (u1x + u2x) * s},${cy + (u1y + u2y) * s} ${cx + u2x * s},${cy + u2y * s}`}
            fill="none" stroke={markStroke} strokeWidth={swMark}
          />
        );
      }
      const x1 = cx + Math.cos(a1) * r, y1 = cy - Math.sin(a1) * r;
      const x2 = cx + Math.cos(a2) * r, y2 = cy - Math.sin(a2) * r;
      let diff = a2 - a1;
      while (diff <= -Math.PI) diff += 2 * Math.PI;
      while (diff > Math.PI) diff -= 2 * Math.PI;
      let large = Math.abs(diff) > Math.PI ? 1 : 0;
      let sweep = diff > 0 ? 0 : 1;
      // Reflex flips to the opposite side of the vertex.
      if ((o as any).reflex) {
        large = 1 - large;
        sweep = 1 - sweep;
      }
      const labelAngle = (o as any).reflex ? a1 + diff / 2 + Math.PI : a1 + diff / 2;
      const baseLx = cx + Math.cos(labelAngle) * (r + 12);
      const baseLy = cy - Math.sin(labelAngle) * (r + 12);
      const vOff = (o as any).valueOffset as { dx: number; dy: number } | undefined;
      // An angle value that lands outside the frame is cut off by the viewBox,
      // so keep it inside, allowing for the text's own width.
      const vHalf = 3.4 * String(o.value ?? "").length + 4;
      const rawLx = vOff ? baseLx + vOff.dx : baseLx;
      const rawLy = vOff ? baseLy + vOff.dy : baseLy;
      const lx = Math.min(Math.max(rawLx, vHalf), scene.bounds.width + 2 * pad - vHalf);
      const ly = Math.min(Math.max(rawLy, 10), scene.bounds.height + 2 * pad - 6);

      return (
        <g key={o.id}>
          <path
            d={`M ${x1} ${y1} A ${r} ${r} 0 ${large} ${sweep} ${x2} ${y2}`}
            fill="none" stroke={markStroke} strokeWidth={swMark}
          />
          {o.marker === "double" && (
            <path
              d={`M ${cx + Math.cos(a1) * (r - 4)} ${cy - Math.sin(a1) * (r - 4)} A ${r - 4} ${r - 4} 0 ${large} ${sweep} ${cx + Math.cos(a2) * (r - 4)} ${cy - Math.sin(a2) * (r - 4)}`}
              fill="none" stroke={markStroke} strokeWidth={swMark}
            />
          )}
          {o.value && (
            <text
              {...TEXT_INK_PROPS}
              x={lx} y={ly}
              fontFamily={LABEL_FONT} fontSize={(o as any).valueFontSize ?? 12}
              fill={(o as any).valueColor ?? stroke} textAnchor="middle" dominantBaseline="middle"
            >
              {o.value}
            </text>
          )}
        </g>
      );
    }
    case "polygon": {
      const pts = o.points
        .map((id) => pointById(scene, id))
        .filter((p): p is GeoPoint => !!p)
        .map((p) => `${p.x + pad},${p.y + pad}`)
        .join(" ");
      if (!pts) return null;
      return (
        <polygon
          key={o.id}
          points={pts}
          fill={o.fill ?? "none"}
          stroke={stroke}
          strokeWidth={sw}
          strokeLinejoin="round"
        />
      );
    }
    case "region": {
      // If per-edge geometry references exist, build an SVG path that
      // follows those edges (arcs/circles/curves as well as straight
      // segments). Fall back to the straight-polygon renderer when no
      // edges are stored (legacy regions).
      if (o.edges && o.edges.length === o.boundary.length) {
        const d = regionEdgesToPath(scene, o.boundary, o.edges, pad);
        if (!d) return null;
        return (
          <path
            key={o.id}
            d={d}
            fill={o.fill ?? "#2563eb"}
            fillOpacity={o.opacity ?? 0.2}
            stroke="none"
            fillRule="evenodd"
          />
        );
      }
      const pts = o.boundary
        .map((id) => pointById(scene, id))
        .filter((p): p is GeoPoint => !!p)
        .map((p) => `${p.x + pad},${p.y + pad}`)
        .join(" ");
      if (!pts) return null;
      return (
        <polygon
          key={o.id}
          points={pts}
          fill={o.fill ?? "#2563eb"}
          fillOpacity={o.opacity ?? 0.2}
          stroke="none"
        />
      );
    }
    case "label": {
      const lx = o.x + pad, ly = o.y + pad;
      const rot = normalizeRotation(o.rotation);
      // Pivot on the visual centre of the text so it spins in place.
      const { cx, cy } = labelCenter({ ...o, x: lx, y: ly });
      return (
        <text
          {...TEXT_INK_PROPS}
          key={o.id}
          x={lx} y={ly}
          fontFamily={LABEL_FONT} fontSize={o.fontSize ?? 13}
          fontStyle={o.italic ? "italic" : "normal"}
          fill={o.color ?? stroke} textAnchor="middle"
          transform={rot ? `rotate(${rot} ${cx} ${cy})` : undefined}
        >
          {o.text}
        </text>
      );
    }

  }
  return null;
}

/** Catmull-Rom -> cubic Bezier smooth path through the given points. */
function catmullRomPath(pts: { x: number; y: number }[]): string {
  if (pts.length < 2) return "";
  if (pts.length === 2) return `M ${pts[0].x} ${pts[0].y} L ${pts[1].x} ${pts[1].y}`;
  const p = pts;
  let d = `M ${p[0].x} ${p[0].y}`;
  for (let i = 0; i < p.length - 1; i++) {
    const p0 = p[i - 1] ?? p[i];
    const p1 = p[i];
    const p2 = p[i + 1];
    const p3 = p[i + 2] ?? p2;
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${c1x} ${c1y} ${c2x} ${c2y} ${p2.x} ${p2.y}`;
  }
  return d;
}
