/**
 * Diagram bands on the Smartboard.
 *
 * The diagram icon beside "Solution" opens a band: a clean strip between two
 * yellow lines that sits BETWEEN rows of the solution, never on top of them.
 * Rows from the band's row downwards are pushed down by the band's height
 * (the same push-down the board already uses for tall ink), so dragging the
 * band lower lets the rows it passes move back up above it.
 *
 * Every opening of the icon is its own drawing, at its own row. Pieces are
 * stored in band coordinates that never move: the band only grows to the
 * right and downwards, so a placed piece stays exactly where it was put.
 */
import {
  assignStampInstances, buildDiagramPuzzle, evaluatePuzzleJoints, gradeDiagramPuzzle, puzzleSelection,
  stampPieceIds, transform, type Placement, type PuzzlePiece, type StampInstance,
} from "@/lib/geometry/diagramPuzzle";
import { pointById, type GeometryScene } from "@/lib/geometry/scene";
import type { RowOverflow } from "@/lib/smartboard/rowReflow";

export interface DiagramDrawing {
  /** Unique per opening of the diagram icon. */
  id: string;
  /** The diagram activity (SolutionObject objId) this drawing is of. */
  objId: string;
  /** The band sits directly above this row; it and every row below move down. */
  row: number;
  instances: StampInstance[];
}

/** Fixed top-left corner of every band, in diagram units (1 unit = 1 px). */
export const BAND_ORIGIN = { x: -16, y: -16 } as const;
/** Clear space kept around the drawing inside the yellow lines. */
export const BAND_PADDING = 20;

type Board = ReturnType<typeof buildDiagramPuzzle>;
const boards = new WeakMap<GeometryScene, Board>();
/** The stamp tray of a diagram: every cut piece plus every uncut part. */
export function bandBoard(scene: GeometryScene): Board {
  let board = boards.get(scene);
  if (!board) {
    board = buildDiagramPuzzle(scene, stampPieceIds(scene));
    boards.set(scene, board);
  }
  return board;
}

function pieceExtent(scene: GeometryScene, piece: PuzzlePiece, pose: Placement) {
  const points = piece.variants[0].map((point) => transform(point, piece.origin, pose));
  for (const object of scene.objects) {
    if ((object.type !== "circle" && object.type !== "arc") || !piece.visible.includes(object.id)) continue;
    const center = pointById(scene, object.center);
    if (!center) continue;
    const world = transform(center, piece.origin, pose);
    points.push({ x: world.x - object.r, y: world.y - object.r }, { x: world.x + object.r, y: world.y + object.r });
  }
  if (!points.length) points.push({ x: pose.x, y: pose.y });
  return {
    minX: Math.min(...points.map((point) => point.x)), minY: Math.min(...points.map((point) => point.y)),
    maxX: Math.max(...points.map((point) => point.x)), maxY: Math.max(...points.map((point) => point.y)),
  };
}

/**
 * The band's drawing frame. It starts as tall as the original diagram and
 * grows (never shrinks below that, never moves its corner) to hold every
 * placed piece, so there is no "More space" button.
 */
export function bandFrame(scene: GeometryScene, instances: readonly StampInstance[], minWidth = 0) {
  const board = bandBoard(scene);
  const pieces = new Map(board.pieces.map((piece) => [piece.id, piece]));
  let maxX = scene.bounds.width;
  let maxY = scene.bounds.height;
  for (const instance of instances) {
    const piece = pieces.get(instance.piece);
    if (!piece) continue;
    const extent = pieceExtent(scene, piece, instance);
    maxX = Math.max(maxX, extent.maxX);
    maxY = Math.max(maxY, extent.maxY);
  }
  const width = Math.max(minWidth, maxX + BAND_PADDING - BAND_ORIGIN.x);
  const height = maxY + BAND_PADDING - BAND_ORIGIN.y;
  return { left: BAND_ORIGIN.x, top: BAND_ORIGIN.y, width, height };
}

/** Keep a dropped piece inside the band's fixed top-left corner. */
export function keepInsideBand(scene: GeometryScene, piece: PuzzlePiece, pose: Placement): Placement {
  const extent = pieceExtent(scene, piece, pose);
  const dx = Math.max(0, BAND_ORIGIN.x + 4 - extent.minX);
  const dy = Math.max(0, BAND_ORIGIN.y + 4 - extent.minY);
  return dx || dy ? { ...pose, x: pose.x + dx, y: pose.y + dy } : pose;
}

/** Band height on the board, rounded up to whole rows so the ruling stays aligned. */
export function bandHeightPx(scene: GeometryScene, instances: readonly StampInstance[], pitch: number): number {
  const { height } = bandFrame(scene, instances);
  const safePitch = Number.isFinite(pitch) && pitch > 0 ? pitch : 40;
  return Math.ceil((height + 8) / safePitch) * safePitch;
}

/** Row push-down entries: each band pushes its own row and every row below it. */
export function bandShiftEntries(drawings: readonly DiagramDrawing[], heights: Readonly<Record<string, number>>): RowOverflow[] {
  return drawings.flatMap((drawing) => {
    const px = heights[drawing.id] ?? 0;
    return px > 0 ? [[drawing.row, px, true] as RowOverflow] : [];
  });
}

/** The nearest row in [min, max] to `wanted` that no other band uses. */
export function freeBandRow(drawings: readonly DiagramDrawing[], wanted: number, min: number, max: number, self?: string): number {
  const low = Math.floor(min);
  const high = Math.max(low, Math.floor(max));
  const target = Math.min(high, Math.max(low, Math.round(Number.isFinite(wanted) ? wanted : low)));
  const taken = new Set(drawings.filter((drawing) => drawing.id !== self).map((drawing) => drawing.row));
  for (let step = 0; step <= high - low + 1; step++) {
    for (const row of step ? [target + step, target - step] : [target]) {
      if (row >= low && row <= high && !taken.has(row)) return row;
    }
  }
  return high + 1 + taken.size;
}

export interface BandSnapshot {
  scene: GeometryScene;
  placements: [string, Placement][];
  instances: StampInstance[];
  graphReference?: Record<string, unknown>;
}

/** What the grader sees for one drawing: one pose per graded piece. */
export function bandSnapshot(scene: GeometryScene, instances: readonly StampInstance[], graphReference?: Record<string, unknown>): BandSnapshot {
  const graded = buildDiagramPuzzle(scene, puzzleSelection(scene));
  const assigned = assignStampInstances(graded.pieces, instances, !!graphReference);
  return { scene, placements: [...assigned], instances: [...instances], ...(graphReference ? { graphReference } : {}) };
}

/** Correct joints of a snapshot; a complete reconstruction ranks above any partial one. */
export function snapshotRank(snapshot: { scene: GeometryScene; placements: [string, Placement][]; instances?: StampInstance[]; graphReference?: Record<string, unknown> }): number {
  const graded = buildDiagramPuzzle(snapshot.scene, puzzleSelection(snapshot.scene));
  const placements = new Map(snapshot.placements);
  const anchored = !!snapshot.graphReference || (!snapshot.instances && !!graded.scaffoldIds.length);
  const complete = graded.pieces.every((piece) => placements.has(piece.id)) && gradeDiagramPuzzle(graded.pieces, placements, anchored);
  const correct = evaluatePuzzleJoints(graded.pieces, placements, complete, !!snapshot.graphReference).filter((joint) => joint.correct).length;
  return (complete ? 1_000_000 : 0) + correct * 1000 + Math.min(999, placements.size);
}

/**
 * The attempt graded for one diagram: the best of its drawings, so drawing
 * the diagram again further down never lowers the marks already earned.
 * On a tie the latest drawing wins.
 */
export function bestSnapshot<T extends Parameters<typeof snapshotRank>[0]>(snapshots: readonly T[]): T | undefined {
  let best: T | undefined;
  let bestRank = -1;
  for (const snapshot of snapshots) {
    const rank = snapshotRank(snapshot);
    if (rank >= bestRank) { best = snapshot; bestRank = rank; }
  }
  return best;
}

/** Board-session payload → drawings, dropping anything malformed. */
export function sanitizeDrawings(raw: unknown): Record<string, DiagramDrawing[]> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, DiagramDrawing[]> = {};
  for (const [question, list] of Object.entries(raw as Record<string, unknown>)) {
    if (!Array.isArray(list)) continue;
    const drawings = list.flatMap((item): DiagramDrawing[] => {
      if (!item || typeof item !== "object") return [];
      const { id, objId, row, instances } = item as Record<string, unknown>;
      if (typeof id !== "string" || typeof objId !== "string" || typeof row !== "number" || !Number.isFinite(row)) return [];
      const clean = (Array.isArray(instances) ? instances : []).flatMap((instance): StampInstance[] => {
        if (!instance || typeof instance !== "object") return [];
        const value = instance as Record<string, unknown>;
        if (typeof value.iid !== "string" || typeof value.piece !== "string") return [];
        if (![value.x, value.y, value.angle].every((n) => typeof n === "number" && Number.isFinite(n))) return [];
        return [{ iid: value.iid, piece: value.piece, x: value.x as number, y: value.y as number, angle: value.angle as number,
          ...(typeof value.owner === "string" ? { owner: value.owner } : {}) }];
      });
      return [{ id, objId, row: Math.max(0, Math.round(row)), instances: clean }];
    });
    if (drawings.length) out[question] = drawings;
  }
  return out;
}
