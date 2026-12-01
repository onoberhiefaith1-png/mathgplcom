import type { AssetDef } from "./types";

const builder = (
  id: string,
  label: string,
  visual: string,
  defaults: Record<string, unknown> = {},
  group = "Calculations",
): AssetDef => ({
  id: "math-builder-" + id,
  label,
  category: "Math Builders",
  group,
  keywords: [label.toLowerCase()],
  render: { kind: "visual", visual, attrs: { ...defaults, mathBuilder: id } },
});

export const MATH_BUILDERS = [
  builder("baseConversion", "Number-base conversion", "baseConversion"),
  builder("lcmLadder", "LCM division ladder", "divisionLadder", { cols: 2 }),
  builder("hcfLadder", "HCF division ladder", "divisionLadder", { cols: 2 }),
  builder("primeLadder", "Prime factorisation ladder", "divisionLadder"),
  builder("longDivision", "Long division", "longDivision"),
  builder("venn", "Two-set Venn diagram", "builderVenn", {}, "Relationships"),
  builder("barChart", "Bar chart", "builderBar", {}, "Charts"),
];

export const mathBuilderById = (id: string | undefined) =>
  MATH_BUILDERS.find((builder) => builder.id.toLowerCase() === "math-builder-" + id?.toLowerCase());
