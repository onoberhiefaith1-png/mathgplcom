// Diagram source of truth for the Floating Number pages and the Smartboard.
//
// A highlighted diagram used to travel as a COPY frozen inside
// `floating_highlights` at the moment it was highlighted. Editing the diagram
// in the lesson note afterwards (moving a label, fixing an angle value) did
// not reach that copy, and a puzzle cut in Diagrams > Geometry properties >
// Puzzle never reached the generating page, while a puzzle cut on the
// generating page never reached the lesson note.
//
// The rule now: the lesson-note diagram is the single source of truth for the
// drawing. The puzzle lives with the diagram in `scene.meta.diagramPuzzle`;
// whichever editor saved it last wins (`updatedAt`), so it can be created once
// and edited from either place.

import type { SolutionObject } from "./solutionItems";
import { isPuzzleDiagram } from "./solutionItems";

type Attrs = Record<string, any>;
export type Scene = { meta?: Record<string, unknown> } & Record<string, unknown>;

const sceneOf = (attrs: Attrs | undefined): Scene | undefined =>
  attrs?.scene && typeof attrs.scene === "object" ? attrs.scene as Scene : undefined;

const puzzleOf = (attrs: Attrs | undefined): Record<string, unknown> | undefined => {
  const puzzle = sceneOf(attrs)?.meta?.diagramPuzzle;
  return puzzle && typeof puzzle === "object" ? puzzle as Record<string, unknown> : undefined;
};

/** When the puzzle was last saved. Puzzles saved before this rule count as 0. */
export const puzzleUpdatedAt = (attrs: Attrs | undefined): number => {
  const stamp = Number(puzzleOf(attrs)?.updatedAt);
  return Number.isFinite(stamp) ? stamp : 0;
};

const hasPieces = (attrs: Attrs | undefined) => {
  const pieces = puzzleOf(attrs)?.pieces;
  return Array.isArray(pieces) && pieces.length > 0;
};

/**
 * The puzzle that should win. The newer save wins; on a tie the lesson note
 * wins, except that an old puzzle cut only on the generating page (no stamp
 * on either side, no puzzle in the note) is carried over instead of lost.
 */
export function winningPuzzle(source: Attrs | undefined, copy: Attrs | undefined) {
  const a = puzzleUpdatedAt(source);
  const b = puzzleUpdatedAt(copy);
  if (b > a) return puzzleOf(copy);
  if (a > b) return puzzleOf(source);
  if (!hasPieces(source) && hasPieces(copy)) return puzzleOf(copy);
  return puzzleOf(source);
}

/** Attrs with this puzzle stored in `scene.meta.diagramPuzzle` (or removed). */
export function withPuzzleAttrs(attrs: Attrs, puzzle: Record<string, unknown> | undefined, fallbackScene?: Scene): Attrs {
  // A Smart Graph keeps its shapes on the node; its puzzle needs a full scene
  // record to live in, so borrow the one the puzzle was cut on.
  if (!puzzle && !sceneOf(attrs)) return attrs;
  const scene = sceneOf(attrs) ?? fallbackScene ?? {};
  const meta = { ...(scene.meta ?? {}) };
  if (puzzle) meta.diagramPuzzle = puzzle;
  else delete meta.diagramPuzzle;
  return { ...attrs, scene: { ...scene, meta } };
}

/** The current lesson-note object for a highlighted copy, matched by identity. */
export function findSourceObject<T extends Pick<SolutionObject, "objId" | "nodeType" | "diagramId">>(
  copy: Pick<SolutionObject, "objId" | "nodeType" | "diagramId" | "attrs">,
  sources: readonly T[],
): T | undefined {
  const diagramId = copy.diagramId ?? copy.attrs?.diagramId;
  return sources.find((source) => source.objId === copy.objId && source.nodeType === copy.nodeType)
    ?? (diagramId ? sources.find((source) => source.nodeType === copy.nodeType &&
      (source.diagramId ?? (source as any).attrs?.diagramId) === diagramId) : undefined);
}

/**
 * Refresh a highlighted diagram copy from the lesson note: the drawing (label
 * positions, values, everything) comes from the note, the puzzle from the
 * newer save. The copy keeps its own identity, placement and activity flag.
 */
export function refreshDiagramCopy<T extends SolutionObject>(copy: T, sources: readonly SolutionObject[]): T {
  if (!isPuzzleDiagram(copy)) return copy;
  const source = findSourceObject(copy, sources);
  if (!source || !isPuzzleDiagram(source)) return copy;
  const attrs = withPuzzleAttrs({ ...source.attrs }, winningPuzzle(source.attrs, copy.attrs), sceneOf(copy.attrs));
  if (copy.attrs?.diagramActivity === true) attrs.diagramActivity = true;
  else delete attrs.diagramActivity;
  return { ...copy, attrs };
}

/** Refresh every highlighted diagram (and note diagram) against the lesson note. */
export function refreshHighlightDiagrams<H extends { object?: any; noteObjects?: any }>(
  highlights: readonly H[],
  sources: readonly SolutionObject[],
): H[] {
  if (!sources.length) return [...highlights];
  return highlights.map((highlight) => {
    let next = highlight;
    if (highlight?.object && typeof highlight.object === "object") {
      const object = refreshDiagramCopy(highlight.object as SolutionObject, sources);
      if (object !== highlight.object) next = { ...next, object };
    }
    if (Array.isArray(highlight?.noteObjects)) {
      const noteObjects = highlight.noteObjects.map((object: SolutionObject) =>
        object && typeof object === "object" ? refreshDiagramCopy(object, sources) : object);
      if (noteObjects.some((object: unknown, i: number) => object !== highlight.noteObjects[i])) next = { ...next, noteObjects };
    }
    return next;
  });
}

/** Store a puzzle on the matching object(s) of a block's `content_json`. */
export function applyPuzzleToObjects(
  contentJson: unknown,
  target: Pick<SolutionObject, "objId" | "nodeType" | "diagramId" | "attrs">,
  puzzle: Record<string, unknown> | undefined,
  fallbackScene?: Scene,
): { json: unknown; changed: boolean } {
  const json = contentJson && typeof contentJson === "object" ? contentJson as { objects?: unknown } : null;
  if (!json || !Array.isArray(json.objects)) return { json: contentJson, changed: false };
  const objects = json.objects as SolutionObject[];
  const source = findSourceObject(target, objects.filter((object) => object && typeof object === "object"));
  if (!source) return { json: contentJson, changed: false };
  return {
    json: { ...json, objects: objects.map((object) => object === source ? { ...object, attrs: withPuzzleAttrs(object.attrs ?? {}, puzzle, fallbackScene) } : object) },
    changed: true,
  };
}

/** Store a puzzle on the lesson-note node with this persistent diagram id. */
export function applyPuzzleToDocument(
  doc: unknown,
  diagramId: string | null | undefined,
  puzzle: Record<string, unknown> | undefined,
  fallbackScene?: Scene,
): { doc: unknown; changed: boolean } {
  if (!diagramId || !doc || typeof doc !== "object") return { doc, changed: false };
  let changed = false;
  const walk = (node: any): any => {
    if (!node || typeof node !== "object") return node;
    let next = node;
    if (node.attrs?.diagramId === diagramId && (node.type === "geometryDiagram" || node.type === "smartGraph")) {
      next = { ...node, attrs: withPuzzleAttrs(node.attrs, puzzle, fallbackScene) };
      changed = true;
    }
    if (Array.isArray(node.content)) {
      const content = node.content.map(walk);
      if (content.some((child: unknown, i: number) => child !== node.content[i])) next = { ...next, content };
    }
    return next;
  };
  const result = walk(doc);
  return { doc: result, changed };
}
