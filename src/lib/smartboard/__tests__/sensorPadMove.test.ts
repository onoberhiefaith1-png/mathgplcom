// NB-19 — the D-pad on a Game writing surface.
//   ◀ ▶ walk the caret one position; ▶ at the end of the writing steps into
//   blank space (a space), so "remainder" ▶ "7" reads "remainder 7".
//   ▲ ▼ go into / out of a superscript or subscript first, then to the
//   surface above / below.
// And Fix 1: a writing surface grows to the question's width before wrapping.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { insertChar, mkChar, mkPower, mkSub, mkSup, type Cursor, type Row } from "@/lib/smartboard/mathTree";
import { padHorizontal } from "@/lib/smartboard/sensorPadMove";
import { canGameMoveVertical, gameMoveVertical } from "@/lib/smartboard/gameSensor";

const chars = (s: string): Row => Array.from(s).map(mkChar);
const text = (row: Row): string => row.map((n) => (n.kind === "char" ? n.ch : "□")).join("");
const at = (index: number, path: number[] = []): Cursor => ({ path, index });

/** Replays what PresentationView does with each pad step. */
function press(row: Row, cursor: Cursor, dir: 1 | -1): { row: Row; cursor: Cursor } {
  const step = padHorizontal(row, cursor, dir);
  if (step.kind === "move") return { row, cursor: step.cursor };
  if (step.kind === "space") { const r = insertChar(row, cursor, " "); return { row: r.root, cursor: r.cursor }; }
  return { row, cursor };
}

describe("D-pad ◀ ▶ on a writing surface", () => {
  it("walks the caret back and forward one position at a time", () => {
    const row = chars("7×8");
    let s = { row, cursor: at(3) };
    s = press(s.row, s.cursor, -1); expect(s.cursor).toEqual(at(2));
    s = press(s.row, s.cursor, -1); expect(s.cursor).toEqual(at(1));
    s = press(s.row, s.cursor, 1); expect(s.cursor).toEqual(at(2));
    expect(text(s.row)).toBe("7×8");
  });

  it("◀ at the very start does nothing", () => {
    expect(padHorizontal(chars("61"), at(0), -1)).toEqual({ kind: "none" });
  });

  it("▶ at the end steps into blank space: remainder ▶ 7 → 'remainder 7'", () => {
    let s = { row: chars("61÷9 =6 remainder"), cursor: at(17) };
    s = press(s.row, s.cursor, 1);
    expect(text(s.row)).toBe("61÷9 =6 remainder ");
    const typed = insertChar(s.row, s.cursor, "7");
    expect(text(typed.root)).toBe("61÷9 =6 remainder 7");
  });

  it("repeated ▶ keeps moving on into more blank space", () => {
    let s = { row: chars("x"), cursor: at(1) };
    for (let i = 0; i < 3; i++) s = press(s.row, s.cursor, 1);
    expect(text(s.row)).toBe("x   ");
    expect(s.cursor).toEqual(at(4));
  });

  it("▶ inside a script slot leaves the slot instead of adding a space", () => {
    const sup = mkSup();
    (sup as { rows: Row[] }).rows = [chars("2")];
    const row: Row = [...chars("x"), sup];
    const step = padHorizontal(row, at(1, [1, 0]), 1);
    expect(step.kind).toBe("move");
    if (step.kind === "move") expect(step.cursor.path).toEqual([]);
  });
});

describe("D-pad ▲ ▼ — scripts first, then the surface above / below", () => {
  it("▲ beside a power enters its exponent; ▼ comes back out", () => {
    const power = mkPower();
    (power as { rows: Row[] }).rows = [chars("x"), []];
    const row: Row = [power];
    const up = gameMoveVertical(row, at(1), -1)!;
    expect(up.path).toEqual([0, 1]);
    expect(gameMoveVertical(row, up, 1)).not.toBeNull();
  });

  it("▼ beside a subscript enters it", () => {
    const row: Row = [...chars("a"), mkSub()];
    expect(canGameMoveVertical(row, at(2), 1)).toBe(true);
    expect(gameMoveVertical(row, at(2), 1)!.path).toEqual([1, 0]);
  });

  it("on plain writing ▲ ▼ do not stay on the surface (the line changes instead)", () => {
    const row = chars("7×8 +5 = 61");
    expect(canGameMoveVertical(row, at(4), -1)).toBe(false);
    expect(canGameMoveVertical(row, at(4), 1)).toBe(false);
  });

  it("the Game's ▲ ▼ go through the script-first step; ◀ ▶ through padHorizontal", () => {
    const src = readFileSync(resolve(__dirname, "../../../components/smartboard/PresentationView.tsx"), "utf8");
    expect(src).toMatch(/gameChrome \? gameVertical\(-1\)/);
    expect(src).toMatch(/padHorizontal\(rowInk, cursorRef\.current, dir\)/);
  });
});

describe("Fix 1 — writing surfaces grow to the question's width", () => {
  const stage = readFileSync(resolve(__dirname, "../../../components/imagine/ImagineStage.tsx"), "utf8");
  it("draws all board rows of a Game Line in one wrapping flow", () => {
    expect(stage).toMatch(/data-game-surface-flow/);
    expect(stage).not.toMatch(/<div key=\{r\.sourceRow\}/);
  });
  it("caps each answer surface at the measured question width", () => {
    expect(stage).toMatch(/maxWidthPx=\{index > 0 \? questionWidth : null\}/);
    expect(stage).toMatch(/maxWidth: `\$\{maxWidthPx \/ \(surfaceScale \|\| 1\)\}px`/);
  });
});
