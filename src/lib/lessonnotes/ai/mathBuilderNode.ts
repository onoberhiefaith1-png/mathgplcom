import { plotWorking, seriesBarsWorking } from "@/lib/lessonnotes/assets/plotWorking";
import { bestFitWorking, statsWorking } from "@/lib/lessonnotes/assets/statsWorking";
import { branchingWorking, classificationWorking } from "@/lib/lessonnotes/assets/classificationWorking";
import { factorTreeWorking, mappingWorking } from "@/lib/lessonnotes/assets/relationshipWorking";
import { divisionWorking, longDivisionLayout } from "@/lib/lessonnotes/assets/divisionWorking";
import { verticalWorking } from "@/lib/lessonnotes/assets/verticalWorking";
import { mathBuilderById } from "@/lib/lessonnotes/assets/mathBuilders";

const cells = (input?: string) => (input ?? "").split("|").map((value) => value.trim());
const rows = (input?: string) => (input ?? "").split(";").map((row) => cells(row));
const integer = (value: string) => /^\d{1,15}$/.test(value);

const decimal = (value: string) => /^\d+(?:\.\d+)?$/.test(value);
function probability(value: string): number {
  const [numerator, denominator = "1", extra] = value.split("/").map((part) => part.trim());
  if (extra !== undefined || !decimal(numerator) || !decimal(denominator) || Number(denominator) === 0) return NaN;
  return Number(numerator) / Number(denominator);
}

export function mathBuilderNode(params: Record<string, string>) {
  const builder = mathBuilderById(params.kind);
  if (builder?.render.kind !== "visual") return null;
  const attrs = { ...builder.render.attrs };
  const kind = attrs.mathBuilder;
  if (builder.render.visual === "builderVertical") {
    const working = verticalWorking(String(kind), params);
    if (!working) return null;
    Object.assign(attrs, working);
  } else if (builder.render.visual === "builderDivision") {
    const working = divisionWorking(String(kind), params);
    if (!working) return null;
    Object.assign(attrs, working);
  } else if (builder.render.visual === "builderPlot" || builder.render.visual === "builderSeriesBars") {
    const working = kind === "bestFitLine" ? bestFitWorking(params)
      : builder.render.visual === "builderPlot" ? plotWorking(String(kind), params) : seriesBarsWorking(String(kind), params);
    if (!working) return null;
    Object.assign(attrs, working);
  } else if (builder.render.visual === "builderStats" || builder.render.visual === "builderClassification" || kind === "mathBranching") {
    const working = kind === "mathBranching" ? branchingWorking(params)
      : builder.render.visual === "builderStats" ? statsWorking(String(kind), params) : classificationWorking(String(kind), params);
    if (!working) return null;
    Object.assign(attrs, working);
  } else if (kind === "baseConversion") {
    const { base = "", decimal = "" } = params;
    const radix = Number(base);
    if (!integer(base) || radix < 2 || radix > 36 || !integer(decimal)) return null;
    const working: { b: string; q: string; r: string }[] = [];
    let value = Number(decimal);
    do {
      working.push({ b: String(radix), q: String(value), r: (value % radix).toString(radix).toUpperCase() });
      value = Math.floor(value / radix);
    } while (value > 0);
    attrs.rows = working;
  } else if (kind === "venn") {
    const labels = cells(params.sets);
    const values = cells(params.counts);
    if (labels.length !== 2 || labels.some((label) => !label) ||
        values.length !== 4 || values.some((value) => !integer(value))) return null;
    attrs.labels = labels;
    attrs.values = values;
  } else if (kind === "factorTree") {
    const working = factorTreeWorking(params.number);
    if (!working) return null;
    Object.assign(attrs, working);
  } else if (kind === "mappingDiagram") {
    const working = mappingWorking(params.domain ?? "", params.range ?? "", params.outputs ?? "");
    if (!working) return null;
    Object.assign(attrs, working);
  } else if (kind === "probabilityTree") {
    const labels = cells(params.labels);
    const values = cells(params.probabilities);
    const probabilities = values.map(probability);
    if (labels.length !== 6 || labels.some((label) => !label) || values.length !== 6 ||
      probabilities.some((value) => !Number.isFinite(value) || value < 0 || value > 1)) return null;
    if ([0, 2, 4].some((i) => Math.abs(probabilities[i] + probabilities[i + 1] - 1) > 1e-10)) return null;
    attrs.labels = labels;
    attrs.values = values;
  } else if (kind === "pieChart") {
    const labels = cells(params.labels);
    const angles = cells(params.angles);
    if (labels.length < 2 || labels.length > 12 || labels.some((label) => !label) ||
      angles.length !== labels.length || angles.some((value) => !decimal(value) || Number(value) > 360) ||
      Math.abs(angles.reduce((sum, angle) => sum + Number(angle), 0) - 360) > 1e-8) return null;
    attrs.labels = labels;
    attrs.values = angles.map((value) => String(Number(value)));
    attrs.colors = cells(params.colors);
  } else if (kind === "barChart") {
    const labels = cells(params.labels);
    const values = cells(params.values);
    const axisMax = Number(params.axisMax);
    if (labels.length < 1 || labels.length > 12 || labels.some((label) => !label) ||
        values.length !== labels.length || !Number.isFinite(axisMax) || axisMax <= 0 ||
        values.some((value) => !/^\d+(?:\.\d+)?$/.test(value) || Number(value) > axisMax)) return null;
    attrs.labels = labels;
    attrs.values = values.map((value) => String(Number(value)));
    attrs.axisMax = axisMax;
    attrs.title = params.title ?? "";
    attrs.axisLabel = params.axisLabel ?? "";
    attrs.colors = cells(params.colors);
  } else if (kind === "longDivision") {
    const layout = longDivisionLayout(params.dividend ?? "", params.divisor ?? "");
    if (!layout) return null;
    Object.assign(attrs, layout, { givenCells: [] });
  } else {
    const divisors = cells(params.divisors);
    const values = rows(params.rows);
    const cols = Number(attrs.cols) || 1;
    if (divisors.length > 48 || divisors.some((value) => !integer(value) || Number(value) < 2) ||
        values.length !== divisors.length + 1 ||
        values.some((row) => row.length !== cols || row.some((value) => !integer(value)))) return null;
    const validLadder = divisors.every((divisor, row) => {
      const factor = Number(divisor);
      const divisible = values[row].map((value) => Number(value) % factor === 0);
      if (kind === "hcfLadder" ? !divisible.every(Boolean) : !divisible.some(Boolean)) return false;
      return values[row].every((value, col) =>
        Number(values[row + 1][col]) === Number(value) / (divisible[col] ? factor : 1));
    });
    const result = values.at(-1)!;
    if (!validLadder || (kind !== "hcfLadder" && result.some((value) => Number(value) !== 1))) return null;
    attrs.divisors = divisors;
    attrs.values = values;
    attrs.givenCells = Array.from({ length: cols }, (_, i) => "0:" + (i + 1));
  }

  return {
    type: "paragraph",
    content: [{ type: "mathVisual", attrs: { family: builder.render.visual, attrs } }],
  };
}
