/**
 * Where the teacher's class-only controls sit on the left edge.
 *
 * The board's left rail (Undo, Redo, Previous section, Next section) is
 * centred at 50% and spans 50% ± 92px. The class controls must never overlap
 * it, or in a class they cover — and swallow taps on — the teacher's
 * navigation. They sit above it, with a gap.
 */
export const LEFT_RAIL_HALF_HEIGHT = 92;
const CONTROL = 44;
const GAP = 8;
const studentAccessOffset = LEFT_RAIL_HALF_HEIGHT + 16 + CONTROL; // bottom edge 16px above the rail
const studentEditOffset = studentAccessOffset + GAP + CONTROL;

export const CLASS_CONTROL_TOP = {
  studentEdit: `calc(50% - ${studentEditOffset}px)`,
  studentAccess: `calc(50% - ${studentAccessOffset}px)`,
} as const;

/** Pixel span (relative to the vertical centre) of each control and the rail. */
export const classControlSpans = () => ({
  rail: [-LEFT_RAIL_HALF_HEIGHT, LEFT_RAIL_HALF_HEIGHT] as const,
  studentEdit: [-studentEditOffset, -studentEditOffset + CONTROL] as const,
  studentAccess: [-studentAccessOffset, -studentAccessOffset + CONTROL] as const,
});
