import { renderMathInline } from "@/lib/notebook/mathRender";
import { numberLineArtSvg, splitNumberLineArt } from "@/lib/lessonnotes/numberLineArt";

/** Question/option text drawn with the Lesson Note maths renderer. A text
 *  number line is drawn as a real one, each label under its own tick. */
export default function McqText({ text, k }: { text: string; k: string }) {
  const numberLine = /[─═]{2}/.test(text);
  const parts = numberLine ? splitNumberLineArt(String(text ?? "").split("\n")) : [];
  if (parts.some((part) => "art" in part)) {
    return (
      <>
        {parts.map((part, i) => "art" in part
          ? <span key={i} data-testid="mcq-number-line" className="block" dangerouslySetInnerHTML={{ __html: numberLineArtSvg(part.art) }} />
          : <span key={i} className={/[─═]{2}/.test(part.line) ? "block whitespace-pre overflow-x-auto font-mono" : "block"}>{/[─═]{2}/.test(part.line) ? part.line : renderMathInline(part.line, `${k}-${i}`)}</span>)}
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
