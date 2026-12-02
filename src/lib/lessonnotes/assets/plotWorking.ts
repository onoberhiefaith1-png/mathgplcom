export type PlotPoint = [number, number];

const numeric = (raw: string) => {
  const value = raw.trim().replace(/^−/, "-");
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)) return NaN;
  const n = Number(value);
  return Number.isFinite(n) && Math.abs(n) <= 1e6 ? n : NaN;
};

export function readPlotPoint(raw: string | undefined): PlotPoint | null {
  const text = (raw ?? "").trim();
  const pair = (text.startsWith("(") && text.endsWith(")") ? text.slice(1, -1) : text).split(",");
  if (pair.length !== 2) return null;
  const x = numeric(pair[0]);
  const y = numeric(pair[1]);
  return Number.isFinite(x) && Number.isFinite(y) ? [x, y] : null;
}

export const plotPointText = ([x, y]: PlotPoint) => "(" + x + ", " + y + ")";
export const samePlotPoint = (a: string, b: string) => {
  const p = readPlotPoint(a), q = readPlotPoint(b);
  return !!p && !!q && Math.abs(p[0] - q[0]) < 1e-9 && Math.abs(p[1] - q[1]) < 1e-9;
};

export const unorderedPlot = (kind: unknown) => kind === "scatterPlot" || kind === "coordinateGraph";

function autoRange(values: number[]): PlotPoint {
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  const step = Math.pow(10, Math.floor(Math.log10(Math.max(1, high - low) / 4)));
  const tick = step * (high - low > step * 16 ? 5 : high - low > step * 8 ? 2 : 1);
  const start = Math.floor(low / tick) * tick;
  const end = Math.ceil(high / tick) * tick;
  return [Number(start.toPrecision(12)), Number((end > start ? end : start + 1).toPrecision(12))];
}

export function plotWorking(kind: string, params: Record<string, string>) {
  const parsed = (params.points ?? "").split(";").map(readPlotPoint);
  if (parsed.length < 1 || parsed.length > 20 || parsed.some((point) => !point)) return null;
  const points = parsed as PlotPoint[];
  if (!unorderedPlot(kind) && points.length < 2) return null;
  if (!unorderedPlot(kind) && points.some(([x], i) => i > 0 && x <= points[i - 1][0])) return null;
  if ((kind === "frequencyPolygon" || kind === "ogive") && points.some(([, y]) => y < 0)) return null;
  if (kind === "ogive" && points.some(([, y], i) => i > 0 && y < points[i - 1][1])) return null;
  const xs = points.map(([x]) => x), ys = points.map(([, y]) => y);
  const xr = params.xRange?.trim() ? readPlotPoint(params.xRange) : autoRange(xs);
  const yr = params.yRange?.trim() ? readPlotPoint(params.yRange) : autoRange(ys);
  if (!xr || !yr || xr[0] >= xr[1] || yr[0] >= yr[1] ||
    points.some(([x, y]) => x < xr[0] || x > xr[1] || y < yr[0] || y > yr[1])) return null;
  return {
    values: points.map(plotPointText),
    xRange: xr,
    yRange: yr,
    xLabel: params.xLabel?.trim() || "x",
    yLabel: params.yLabel?.trim() || "y",
  };
}

export function seriesBarsWorking(kind: string, params: Record<string, string>) {
  const categories = (params.categories ?? "").split("|").map((value) => value.trim());
  const series = (params.series ?? "").split("|").map((value) => value.trim());
  const validNames = (names: string[]) => names.every(Boolean) && new Set(names).size === names.length;
  const raw = (params.heights ?? "").split(";").map((row) => row.split("|").map((value) => value.trim()));
  if (categories.length > 12 || !validNames(categories) || series.length < 2 || series.length > 6 || !validNames(series) ||
    raw.length !== categories.length || raw.some((row) => row.length !== series.length ||
      row.some((value) => !/^\d+(?:\.\d+)?$/.test(value) || !Number.isFinite(Number(value)) || Number(value) > 1e6))) return null;
  const values = raw.map((row) => row.map((value) => String(Number(value))));
  const stacked = kind === "stackedBarChart";
  const highest = Math.max(0, ...values.map((row) => stacked
    ? row.reduce((sum, value) => sum + Number(value), 0)
    : Math.max(...row.map(Number))));
  const max = params.axisMax?.trim() ? Number(params.axisMax) : Math.max(1, Math.ceil(highest / 5) * 5);
  if (!Number.isFinite(max) || max <= 0 || max < highest) return null;
  return { categories, series, values, axisMax: max, yLabel: params.yLabel?.trim() || "Value" };
}
