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

/**
 * Right edge: the Next-section chevron is centred at 50% and is 64px tall.
 * The two-point line tool used to be centred on the same spot, so on every
 * question it covered the chevron and swallowed the teacher's Next taps.
 * It now sits below the chevron, with a gap.
 */
export const RIGHT_NEXT_HALF_HEIGHT = 32;
const RIGHT_TOOL_GAP = 12;
export const RIGHT_TOOL_TOP = `calc(50% + ${RIGHT_NEXT_HALF_HEIGHT + RIGHT_TOOL_GAP}px)`;
export const rightEdgeSpans = () => ({
  next: [-RIGHT_NEXT_HALF_HEIGHT, RIGHT_NEXT_HALF_HEIGHT] as const,
  twoPointTool: [RIGHT_NEXT_HALF_HEIGHT + RIGHT_TOOL_GAP, RIGHT_NEXT_HALF_HEIGHT + RIGHT_TOOL_GAP + CONTROL] as const,
});
