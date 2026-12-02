// Two-set Venn diagram (Math Builder `builderVenn`) — pure data helpers.
//
// Saved attrs (all optional, so diagrams saved before NB-27 are unchanged):
//   labels:    [A, B]                       set names
//   values:    [onlyA, both, onlyB, neither] region values (cells 0:0..0:3)
//   universal: "ξ = 60"                     universal-set label (top right)
//   shading:   { onlyA?, both?, onlyB?, neither? } hex colour per region
//
// When the universal label ends in a number (or is "ξ =" with the number left
// blank) that number becomes a fifth placeable value, cell 0:4.
//
// NB-29: a bare set symbol ("ξ", "U", "ε", "S") is the same as "ξ =" with the
// value left blank, so the ξ label and its placeholder always show.

export const VENN_REGIONS = ["onlyA", "both", "onlyB", "neither"] as const;
export type VennRegion = (typeof VENN_REGIONS)[number];
export type VennShading = Partial<Record<VennRegion, string>>;

/** Cell key of the universal value (row 0, after the four regions). */
export const VENN_UNIVERSAL_KEY = "0:4";

/** The universal label every Venn starts with. */
export const VENN_UNIVERSAL_PREFIX = "ξ =";

/** A label that is only the universal-set symbol (no "=" and no value). */
const BARE_SYMBOL = /^(?:ξ|ε|U|S|E|μ|n\(ξ\)|n\(U\))$/;

export const VENN_SHADE_COLOURS = ["#fde68a", "#bfdbfe", "#bbf7d0", "#fbcfe8", "#ddd6fe", "#fed7aa"];

const HEX = /^#[0-9a-f]{6}$/i;

export const vennNames = (attrs: Record<string, unknown> | null | undefined): [string, string] => {
  const labels = Array.isArray(attrs?.labels) ? (attrs!.labels as unknown[]).map((v) => String(v ?? "")) : [];
  return [labels[0] || "A", labels[1] || "B"];
};

export const vennRegionLabel = (region: VennRegion, names: [string, string]): string =>
  region === "onlyA" ? `${names[0]} only`
    : region === "both" ? `${names[0]} ∩ ${names[1]}`
    : region === "onlyB" ? `${names[1]} only`
    : "Neither";

/** Region colours, keeping only well-formed hex colours. */
export const normalizeVennShading = (raw: unknown): VennShading => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: VennShading = {};
  for (const region of VENN_REGIONS) {
    const colour = (raw as Record<string, unknown>)[region];
    if (typeof colour === "string" && HEX.test(colour)) out[region] = colour;
  }
  return out;
};

export interface VennUniversal {
  /** Whole label as typed, e.g. "ξ = 60". Empty when the teacher left none. */
  label: string;
  /** Text before the value, e.g. "ξ =". */
  prefix: string;
  /** Numeric value ("60") or "" when blank / not numeric. */
  value: string;
  /** True when the label carries a value slot (numeric or blank after "="). */
  placeable: boolean;
}

const NUMBER_TAIL = /^(.*?)(-?\d+(?:\.\d+)?)\s*$/;

export const parseVennUniversal = (raw: unknown): VennUniversal => {
  const label = typeof raw === "string" ? raw.trim() : "";
  if (!label) return { label: "", prefix: "", value: "", placeable: false };
  const m = label.match(NUMBER_TAIL);
  if (m && (m[1].trim() === "" || /[=:]\s*$/.test(m[1]) || /\s$/.test(m[1]))) {
    return { label, prefix: m[1].trim(), value: m[2], placeable: true };
  }
  if (/=\s*$/.test(label)) return { label, prefix: label, value: "", placeable: true };
  if (BARE_SYMBOL.test(label)) return { label, prefix: `${label} =`, value: "", placeable: true };
  return { label, prefix: label, value: "", placeable: false };
};

/** Rebuild the universal label after its value changed on the grid. */
export const withVennUniversalValue = (raw: unknown, value: string): string => {
  const u = parseVennUniversal(raw);
  const prefix = u.label ? u.prefix : VENN_UNIVERSAL_PREFIX;
  const v = String(value ?? "").trim();
  return v ? `${prefix} ${v}`.trim() : prefix;
};

/** Cell values of the Venn grid: four regions plus the universal value when
 *  the universal label has a value slot. */
export const vennGridRow = (attrs: Record<string, unknown>): string[] => {
  const values = Array.isArray(attrs.values) ? (attrs.values as unknown[]).map((v) => String(v ?? "")) : [];
  const row = Array.from({ length: 4 }, (_, i) => values[i] ?? "");
  const u = parseVennUniversal(attrs.universal);
  if (u.placeable) row.push(u.value);
  return row;
};

export const isVennStructure = (structureId: unknown): boolean => structureId === "buildervenn";

/** Spot (percent of the 400×200 box) where each value sits. */
export const VENN_SPOTS: Record<string, { x: number; y: number }> = {
  "0:0": { x: 29, y: 48 },
  "0:1": { x: 50, y: 48 },
  "0:2": { x: 71, y: 48 },
  "0:3": { x: 88, y: 86 },
};
