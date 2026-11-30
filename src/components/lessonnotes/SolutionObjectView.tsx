// Read-only renderer for a captured solution object (table, diagram, chart,
// 3D scene, …). It reuses the SAME TipTap node views the lesson note uses, so
// a Smart Table renders as a table and a geometry diagram as a diagram —
// never as a picture or a text approximation.

import { useMemo } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { GeometryDiagramNode, InlineGeometryDiagram } from "./extensions/GeometryDiagram";
import { ReviewableBoardDiagram } from "@/components/smartboard/ReviewableBoardDiagram";
import { readPuzzleScene } from "@/lib/graph/graphPuzzle";
import { Scene3DDiagramNode, setScene3DPresentationMode } from "./extensions/Scene3DDiagram";
import { MathTableNode } from "./extensions/MathTable";
import { SmartGraphNode } from "./extensions/SmartGraph";
import { SmartCalcNode } from "./extensions/SmartCalc";
import { MathObjectNode } from "./extensions/MathObject";
import { StepAnimationNode } from "./extensions/StepAnimation";
import { MathStructure, MathSlot } from "./extensions/MathStructure";
import { MathVisual } from "./extensions/MathVisual";
import { MathInline } from "./extensions/MathInline";
import { MathBlock } from "./extensions/MathBlock";
import { INLINE_OBJECT_TYPES, isDiagramActivity } from "@/lib/floating/solutionItems";
import { DiagramPuzzlePlayer, DiagramStampBoard, type PuzzleEvaluationSnapshot } from "@/components/smartboard/DiagramPuzzle";
import { puzzleChoices, puzzleSelection } from "@/lib/geometry/diagramPuzzle";
import { CanvasSlideViewer, clampCanvasScale } from "./slides/CanvasSlideViewer";

interface Props {
  nodeType: string;
  attrs: Record<string, any>;
  /** Smartboard presentation: render at full board scale and let 3D scenes
   *  mount themselves (the board is non-interactive, so nothing can click
   *  a "tap to explore" placeholder). */
  presentation?: boolean;
  /** Board zoom — the diagram grows/shrinks with the board, proportionally. */
  zoom?: number;
  /** Notebook owner, forwarded for relationship-view zoom persistence. */
  notebookId?: string;
  /** Audience controls whether unpublished teacher-only properties may show. */
  reviewRole?: "teacher" | "student";
  onPuzzleEvaluate?: (snapshot: PuzzleEvaluationSnapshot) => void;
  puzzleAttempt?: PuzzleEvaluationSnapshot;
  puzzleInk?: string;
  /** Smartboard stamp board: whether its yellow drawing area and tray are open.
   *  Leave undefined for the classic one-copy puzzle. */
  puzzleOpen?: boolean;
}

export const SolutionObjectView = ({ nodeType, attrs, presentation = false, zoom, notebookId, reviewRole = "teacher", onPuzzleEvaluate, puzzleAttempt, puzzleInk, puzzleOpen }: Props) => {
  const geometryScene = useMemo(() => nodeType === "geometryDiagram" || nodeType === "smartGraph"
    ? readPuzzleScene(nodeType, attrs) : null, [nodeType, attrs]);
  // Set BEFORE the editor is created so the node views read it on first mount.
  if (presentation) setScene3DPresentationMode(true);

  // A Canvas presentation renders as its own inline player — one slide at a
  // time, with the same chevrons the lesson note shows.
  if (nodeType === "canvasEmbed" && attrs?.canvasId) {
    return (
      <CanvasSlideViewer
        canvasId={String(attrs.canvasId)}
        canvasName={attrs?.canvasName ? String(attrs.canvasName) : undefined}
        scale={clampCanvasScale(attrs?.scale)}
        authoredZoom={attrs?.zoom}
        authoredOffsetX={attrs?.offsetX}
        authoredOffsetY={attrs?.offsetY}
        presentation={presentation}
      />
    );
  }

  if (geometryScene) {
    if (presentation && isDiagramActivity({ nodeType, attrs })) {
      const selected = puzzleSelection(geometryScene);
      if (selected.length && puzzleChoices(geometryScene).some(({ id }) => selected.includes(id))) {
        if (puzzleOpen !== undefined) {
          return <DiagramStampBoard scene={geometryScene} open={puzzleOpen} ink={puzzleInk} graphReference={nodeType === "smartGraph" ? attrs : undefined} onEvaluate={onPuzzleEvaluate} initialAttempt={puzzleAttempt} />;
        }
        return <DiagramPuzzlePlayer scene={geometryScene} ink={puzzleInk} graphReference={nodeType === "smartGraph" ? attrs : undefined} onEvaluate={onPuzzleEvaluate} initialPlacements={puzzleAttempt?.placements} />;
      }
    }
    // One diagram engine, one renderer: the board strengthens ink, every other
    // read-only surface renders it at note scale, cropped to the figure.
    if (nodeType === "geometryDiagram") return presentation
      ? (
        <ReviewableBoardDiagram
          scene={geometryScene}
          diagramId={String(attrs?.diagramId ?? "")}
          pageLayer={attrs?.pageLayer === true}
          zoom={zoom}
          authoredZoom={attrs?.zoom}
          authoredOffsetX={attrs?.offsetX}
          authoredOffsetY={attrs?.offsetY}
          notebookId={notebookId}
          role={reviewRole}
        />
      )
      : <InlineGeometryDiagram scene={geometryScene} pageLayer={attrs?.pageLayer === true} />;
  }

  // Hooks live in a separate component so the geometry branch above can never
  // change the hook order of a mounted component (that caused React to tear
  // down TipTap's DOM and throw "removeChild ... not a child of this node").
  return <EditorObjectView nodeType={nodeType} attrs={attrs} />;
};

const EditorObjectView = ({ nodeType, attrs }: { nodeType: string; attrs: Record<string, any> }) => {





  const content = useMemo(() => {
    // A page-layer diagram is invisible inside the note (the page overlay draws
    // it there), but on the board it IS the diagram — so render it normally.
    const clean = { ...(attrs ?? {}) };
    if (clean.pageLayer) clean.pageLayer = false;
    const node = { type: nodeType, attrs: clean };
    const inline = INLINE_OBJECT_TYPES.has(nodeType);
    return {
      type: "doc",
      content: [inline ? { type: "paragraph", content: [node] } : node],
    };
  }, [nodeType, attrs]);



  const editor = useEditor(
    {
      editable: false,
      extensions: [
        StarterKit,
        MathInline,
        MathBlock,
        GeometryDiagramNode,
        Scene3DDiagramNode,
        MathTableNode,
        SmartGraphNode,
        SmartCalcNode,
        MathObjectNode,
        StepAnimationNode,
        MathSlot,
        MathStructure,
        MathVisual,
      ],
      content,
      editorProps: {
        attributes: { class: "lesson-doc max-w-none focus:outline-hidden" },
      },
    },
    [content],
  );

  if (!editor) {
    return <div className="text-xs text-foreground/50 py-4">Loading object…</div>;
  }

  return (
    <div className="pointer-events-none select-none">
      <EditorContent editor={editor} />
    </div>
  );
};

export default SolutionObjectView;
