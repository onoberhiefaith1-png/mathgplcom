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
  builder("verticalAddition", "Vertical addition", "builderVertical"),
  builder("verticalSubtraction", "Vertical subtraction", "builderVertical"),
  builder("verticalMultiplication", "Vertical multiplication", "builderVertical"),
  builder("baseConversion", "Number-base conversion", "baseConversion"),
  builder("lcmLadder", "LCM division ladder", "divisionLadder", { cols: 2 }),
  builder("hcfLadder", "HCF division ladder", "divisionLadder", { cols: 2 }),
  builder("primeLadder", "Prime factorisation ladder", "divisionLadder"),
  builder("shortDivision", "Short division", "builderDivision"),
  builder("longDivision", "Long division", "longDivision"),
  builder("baseDivision", "Number-base division", "builderDivision", { radix: 2 }),
  builder("polynomialLongDivision", "Polynomial long division", "builderDivision"),
  builder("syntheticDivision", "Synthetic division", "builderDivision"),
  builder("squareRootWorking", "Digit-by-digit square root", "builderDivision"),
  builder("baseAddition", "Number-base addition", "builderVertical", { radix: 2 }),
  builder("baseSubtraction", "Number-base subtraction", "builderVertical", { radix: 2 }),
  builder("baseMultiplication", "Number-base multiplication", "builderVertical", { radix: 2 }),
  builder("decimalArithmetic", "Decimal arithmetic", "builderVertical"),
  builder("venn", "Two-set Venn diagram", "builderVenn", {}, "Relationships"),
  builder("probabilityTree", "Two-stage probability tree", "builderProbability", {}, "Relationships"),
  builder("factorTree", "Factor tree", "builderFactorTree", {}, "Relationships"),
  builder("mappingDiagram", "Mapping diagram", "builderMapping", {}, "Relationships"),
  builder("barChart", "Bar chart", "builderBar", {}, "Charts"),
  builder("pieChart", "Pie chart", "builderPie", {}, "Charts"),
  builder("multipleBarChart", "Multiple bar chart", "builderSeriesBars", {}, "Charts"),
  builder("stackedBarChart", "Stacked bar chart", "builderSeriesBars", {}, "Charts"),
  builder("lineGraph", "Line graph", "builderPlot", {}, "Charts"),
  builder("scatterPlot", "Scatter diagram", "builderPlot", {}, "Charts"),
  builder("coordinateGraph", "Coordinate graph", "builderPlot", {}, "Charts"),
  builder("frequencyPolygon", "Frequency polygon", "builderPlot", {}, "Charts"),
  builder("ogive", "Cumulative frequency curve", "builderPlot", {}, "Charts"),
];

export const mathBuilderById = (id: string | undefined) =>
  MATH_BUILDERS.find((builder) => builder.id.toLowerCase() === "math-builder-" + id?.toLowerCase());
