// Teaching notes on a Game Line: a left-aligned paragraph that starts at the
// same x as the line's mathematics, with log_a and other maths drawn the same
// way as the rest of the Game (MathLine), not as raw LaTeX.
import { MathLine } from "@/components/gameslate/ReadableMath";

export function GameNote({ text }: { text: string }) {
  const raw = String(text ?? "");
  if (!raw.trim()) return null;
  const paragraphs = raw.replace(/\r\n/g, "\n").split("\n");
  return (
    <div
      data-game-note
      className="mt-2 w-full min-w-0 opacity-70"
      style={{
        textAlign: "left",
        whiteSpace: "pre-wrap",
        overflowWrap: "break-word",
        wordBreak: "break-word",
        maxWidth: "100%",
      }}
    >
      {paragraphs.map((line, index) => (
        <p
          key={index}
          data-game-note-line
          style={{ margin: 0, textAlign: "left", maxWidth: "100%" }}
        >
          {line.length ? <MathLine src={line} /> : "\u00a0"}
        </p>
      ))}
    </div>
  );
}
