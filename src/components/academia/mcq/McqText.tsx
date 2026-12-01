import { Component, Suspense, lazy, useMemo, type ReactNode } from "react";
import { renderMathInline } from "@/lib/notebook/mathRender";
import { isNumberLineRay, numberLineArtSvg, splitNumberLineArt } from "@/lib/lessonnotes/numberLineArt";

const NoteReader = lazy(() => import("@/components/lessonnotes/NoteReader"));

/** A node the reader cannot draw falls back to the stored text, never a blank. */
class RichBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

/** Question/option text drawn with the Lesson Note maths renderer. A text
 *  number line is drawn as a real one, each label under its own tick.
 *  NB-17: when the question carries the lesson note's own `nodes` (a matrix,
 *  table, number line, diagram, image…), they are drawn by the lesson note's
 *  own read-only renderer, so the question looks exactly as approved. */
export default function McqText({ text, k, nodes }: { text: string; k: string; nodes?: unknown[] | null }) {
  const doc = useMemo(() => (Array.isArray(nodes) && nodes.length ? { type: "doc", content: nodes } : null), [nodes]);
  if (doc) {
    const plain = <McqPlainText text={text} k={k} />;
    return (
      <span data-testid="mcq-rich" className="mcq-rich block [&_.lesson-doc]:min-h-0 [&_.lesson-doc]:![color:inherit] [&_.lesson-doc]:[font-size:inherit] [&_.lesson-doc_p]:my-0">
        <RichBoundary fallback={plain}>
          <Suspense fallback={plain}><NoteReader documentJson={doc} /></Suspense>
        </RichBoundary>
      </span>
    );
  }
  return <McqPlainText text={text} k={k} />;
}

function McqPlainText({ text, k }: { text: string; k: string }) {
  const lines = String(text ?? "").split("\n");
  // Any text number line (stored before or after the standard drawing) is
  // drawn through the same model as the lesson note.
  const numberLine = /[─═]{2}/.test(text) || lines.some(isNumberLineRay);
  const parts = numberLine ? splitNumberLineArt(lines) : [];
  if (parts.some((part) => "art" in part)) {
    return (
      <>
        {parts.map((part, i) => "art" in part
          ? <span key={i} data-testid="mcq-number-line" className="block" dangerouslySetInnerHTML={{ __html: numberLineArtSvg(part.art) }} />
          : <span key={i} className={isNumberLineRay(part.line) ? "block whitespace-pre overflow-x-auto font-mono" : "block"}>{isNumberLineRay(part.line) ? part.line : renderMathInline(part.line, `${k}-${i}`)}</span>)}
      </>
    );
  }
  return (
    <>
      {String(text ?? "").split("\n").map((l, i) => (
        <span key={i} className={numberLine ? "block whitespace-pre overflow-x-auto font-mono" : "block"}>{numberLine ? l : renderMathInline(l, `${k}-${i}`)}</span>
      ))}
    </>
  );
}
