// ONE standard text size for everything written on the Smartboard (NB-28).
//
// The board's writing size is `grid.FONT_PX` = BASE_FONT_PX × zoom × text
// scale (see grid.ts). PresentationView publishes that number as the CSS
// custom property `--sb-font-px` on every table / diagram it mounts, and every
// board table or diagram sizes its text and its cells in `em` from it, so:
//   • by default their text is exactly the size of the solution text, and
//   • when the zoom (or text size) changes they scale in the same proportion.
// Nothing here hard-codes a pixel size: the fallback is only used where a
// component renders outside the board (Game surface, previews).

import type { CSSProperties } from "react";

export const BOARD_FONT_VAR = "--sb-font-px";

/** What the board writes with (the active writing profile). */
export interface BoardInk {
  fontStack: string;
  weight: number;
  letterSpacing?: string;
}

/** Style that publishes the board's writing size — and, when given, its
 *  writing font and weight — to everything inside. Mounted on both the
 *  Smartboard table wrapper and the Game table surface. */
export const boardFontVars = (fontPx: number, ink?: BoardInk): CSSProperties =>
  ({
    [BOARD_FONT_VAR]: `${fontPx}px`,
    ...(ink ? {
      "--sb-ink-font": ink.fontStack,
      "--sb-ink-weight": String(ink.weight),
      "--sb-ink-spacing": ink.letterSpacing ?? "normal",
    } : {}),
  }) as CSSProperties;

/** The board's writing font and weight, so table text is the same hand as the
 *  solution text (never a separate mono/sans face and never faded). */
export const boardInkText = (): CSSProperties => ({
  fontFamily: "var(--sb-ink-font, inherit)",
  fontWeight: "var(--sb-ink-weight, inherit)" as CSSProperties["fontWeight"],
  letterSpacing: "var(--sb-ink-spacing, inherit)",
});

/** `font-size` that follows the board's writing size. */
export const boardFontSize = (fallbackPx = 16): string =>
  `var(${BOARD_FONT_VAR}, ${fallbackPx}px)`;

/** A hairline (cell border, rule line) as em of the board writing size, so it
 *  thickens and thins with the zoom like the text it sits next to. */
export const boardHairline = (em: number): string => `${em}em`;
