import { useId } from "react";
import type { VennShading } from "@/lib/lessonnotes/assets/vennWorking";

interface Props {
  names: [string, string];
  shading?: VennShading;
  /** Universal label drawn as text at the top right (omit when an input or a
   *  placeholder sits there instead). */
  universalText?: string;
  className?: string;
  /** Text size in drawing units (the box is 400 wide). Omit for the default.
   *  The Smartboard passes the value that makes the labels exactly one board
   *  text size, because it sizes the whole drawing in em of the board text. */
  fontUnits?: number;
}

/** The real two-set Venn drawing — rectangle, two circles, set names and the
 *  teacher's per-region shading. Shared by the lesson-note editor and the
 *  Smartboard so both show the same diagram. */
export function VennDiagramSvg({ names, shading = {}, universalText, className, fontUnits }: Props) {
  const id = "venn" + useId().replace(/[^a-zA-Z0-9_-]/g, "");
  return (
    <svg viewBox="0 0 400 200" className={className ?? "h-full w-full"} role="img" aria-label="Two-set Venn diagram" data-venn-svg>
      <defs>
        <clipPath id={`${id}-b`}><circle cx="250" cy="96" r="75" /></clipPath>
        <mask id={`${id}-not-b`} maskUnits="userSpaceOnUse" x="0" y="0" width="400" height="200">
          <rect x="0" y="0" width="400" height="200" fill="white" />
          <circle cx="250" cy="96" r="75" fill="black" />
        </mask>
        <mask id={`${id}-not-a`} maskUnits="userSpaceOnUse" x="0" y="0" width="400" height="200">
          <rect x="0" y="0" width="400" height="200" fill="white" />
          <circle cx="150" cy="96" r="75" fill="black" />
        </mask>
        <mask id={`${id}-out`} maskUnits="userSpaceOnUse" x="0" y="0" width="400" height="200">
          <rect x="0" y="0" width="400" height="200" fill="white" />
          <circle cx="150" cy="96" r="75" fill="black" />
          <circle cx="250" cy="96" r="75" fill="black" />
        </mask>
      </defs>
      {shading.neither && (
        <rect x="8" y="8" width="384" height="184" rx="3" fill={shading.neither} mask={`url(#${id}-out)`} data-venn-shade="neither" />
      )}
      {shading.onlyA && (
        <circle cx="150" cy="96" r="75" fill={shading.onlyA} mask={`url(#${id}-not-b)`} data-venn-shade="onlyA" />
      )}
      {shading.onlyB && (
        <circle cx="250" cy="96" r="75" fill={shading.onlyB} mask={`url(#${id}-not-a)`} data-venn-shade="onlyB" />
      )}
      {shading.both && (
        <circle cx="150" cy="96" r="75" fill={shading.both} clipPath={`url(#${id}-b)`} data-venn-shade="both" />
      )}
      <rect x="8" y="8" width="384" height="184" rx="3" fill="none" stroke="currentColor" />
      <circle cx="150" cy="96" r="75" fill="none" stroke="currentColor" strokeWidth="2" />
      <circle cx="250" cy="96" r="75" fill="none" stroke="currentColor" strokeWidth="2" />
      {/* Set names sit inside the top of each circle so the top-right corner
          stays free for the universal-set label. */}
      <text x="116" y="60" textAnchor="middle" fill="currentColor" fontSize={fontUnits} data-venn-name="A">{names[0]}</text>
      <text x="284" y="60" textAnchor="middle" fill="currentColor" fontSize={fontUnits} data-venn-name="B">{names[1]}</text>
      {universalText && (
        <text x="384" y="26" textAnchor="end" fill="currentColor" fontSize={fontUnits} data-venn-universal-text>{universalText}</text>
      )}
    </svg>
  );
}
