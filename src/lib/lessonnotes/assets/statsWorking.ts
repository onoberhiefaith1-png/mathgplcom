import { readPlotPoint, samePlotPoint } from "./plotWorking";

const decimal = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?$/i;
export const readNumber = (s: unknown): number => {
  const value = String(s ?? "").trim().replace(/^−/, "-");
  const n = decimal.test(value) ? Number(value) : NaN;
  return Number.isFinite(n) && Math.abs(n) <= 1e6 ? n : NaN;
};
const list = (text: string | undefined) => (text ?? "").split("|").map((value) => value.trim());
const quantities = (text: string | undefined) => list(text).map(readNumber);
const valuesText = (values: number[]) => values.map((value) => String(Number(value.toPrecision(12))));
const count = (n: number) => Number.isInteger(n) && n >= 0;
const increasing = (numbers: number[]) => numbers.every((n, i) => Number.isFinite(n) && (i === 0 || n > numbers[i - 1]));
const validLabels = (labels: string[]) => labels.length <= 12 && labels.every(Boolean) && new Set(labels).size === labels.length;
const standardLabels = ["Minimum", "Lower quartile", "Median", "Upper quartile", "Maximum"];

function rangeFor(values: number[], declared?: string): [number, number] | null {
  const range = declared?.trim() ? readPlotPoint(declared) : [Math.floor(Math.min(...values) - 1), Math.ceil(Math.max(...values) + 1)] as [number, number];
  return range && range[0] < range[1] && values.every((value) => Number.isFinite(value) && value >= range[0] && value <= range[1])
    ? range : null;
}

export function canonicalLeaves(value: string): string | null {
  const raw = value.trim();
  if (!raw || !/^[0-9]+(?:[ ,]+[0-9]+)*$/.test(raw)) return null;
  const leaves = raw.replace(/[ ,]+/g, "");
  return [...leaves].every((digit, i) => !i || digit >= leaves[i - 1]) ? leaves : null;
}

export function intervalEndpoint(value: string): { number: number; closed: boolean } | null {
  const parts = /^([\[(])?\s*(.*?)\s*([\])])?$/.exec(value.trim());
  if (!parts || Boolean(parts[1]) === Boolean(parts[3])) return null;
  const number = readNumber(parts[2]);
  return Number.isFinite(number) ? { number, closed: parts[1] === "[" || parts[3] === "]" } : null;
}

export function statsWorking(kind: string, params: Record<string, string>) {
  let labels: string[];
  let values: string[];
  if (kind === "histogram") {
    const boundaries = quantities(params.boundaries);
    const frequencies = quantities(params.frequencies);
    if (boundaries.length < 2 || boundaries.length > 13 || !increasing(boundaries) ||
      frequencies.length !== boundaries.length - 1 || frequencies.some((value) => !count(value))) return null;
    const density = frequencies.map((value, i) => value / (boundaries[i + 1] - boundaries[i]));
    const max = params.axisMax?.trim() ? readNumber(params.axisMax) : Math.max(1, Math.ceil(Math.max(...density)));
    if (!Number.isFinite(max) || max <= 0 || density.some((value) => value > max)) return null;
    return { labels: boundaries.slice(0, -1).map((n, i) => n + "–" + boundaries[i + 1]), values: valuesText(density), boundaries, frequencies, axisMax: max };
  }
  if (kind === "dotPlot" || kind === "pictogram") {
    labels = list(params.labels);
    const totals = quantities(params.counts);
    const key = kind === "pictogram" ? readNumber(params.key) : 1;
    if (!validLabels(labels) || totals.length !== labels.length || !(key > 0) ||
      totals.some((value) => !count(value) || value / key > 30) ||
      (kind === "dotPlot" && !increasing(labels.map(readNumber)))) return null;
    return { labels, values: valuesText(totals), key, ...(kind === "dotPlot" ? { axisRange: rangeFor(labels.map(readNumber)) } : {}) };
  }
  if (kind === "boxPlot") {
    const nums = quantities(params.summary);
    const axisRange = rangeFor(nums, params.axisRange);
    if (nums.length !== 5 || !axisRange || nums.some((number, i) => i > 0 && number < nums[i - 1])) return null;
    return { labels: standardLabels, values: valuesText(nums), axisRange };
  }
  if (kind === "stemLeaf") {
    labels = list(params.stems);
    const leaves = list(params.leaves);
    const stems = labels.map(readNumber);
    if (!validLabels(labels) || !increasing(stems) || !stems.every(count) || leaves.length !== labels.length) return null;
    const normalized = leaves.map(canonicalLeaves);
    if (normalized.some((value) => !value || value.length > 30)) return null;
    values = normalized.map(value => [...value!].join(" "));
    return { labels, values, key: params.key?.trim() || (labels[0] + " | " + values[0][0] + " represents " + labels[0] + values[0][0]) };
  }
  if (kind === "numberLine") {
    if (params.interval?.trim()) {
      const endpoint = params.interval.split("|").map(intervalEndpoint);
      if (endpoint.length !== 2 || !endpoint[0] || !endpoint[1] || endpoint[0].number >= endpoint[1].number ||
        !/^[[(]/.test(params.interval.trim()) || !/[\])]$/.test(params.interval.trim())) return null;
      const [left, right] = endpoint;
      const axisRange = rangeFor([left.number, right.number], params.axisRange);
      if (!axisRange) return null;
      return { labels: ["Left endpoint", "Right endpoint"], values: [(left.closed ? "[" : "(") + left.number, right.number + (right.closed ? "]" : ")")], axisRange, interval: true };
    }
    const nums = quantities(params.points);
    const axisRange = rangeFor(nums, params.axisRange);
    if (!axisRange || !increasing(nums) || nums.length > 12) return null;
    return { labels: nums.map((_, i) => "Point " + (i + 1)), values: valuesText(nums), axisRange };
  }
  return null;
}

export function bestFitWorking(params: Record<string, string>) {
  const data = (params.points ?? "").split(";").map(readPlotPoint);
  if (data.length < 3 || data.length > 24 || data.some((point) => !point)) return null;
  const points = data.filter((p): p is [number, number] => !!p);
  const xs = points.map(([x]) => x), ys = points.map(([, y]) => y);
  const low = Math.min(...xs), high = Math.max(...xs);
  if (high <= low) return null;
  const mx = xs.reduce((a,b) => a+b,0) / xs.length, my = ys.reduce((a,b) => a+b,0) / ys.length;
  const slope = points.reduce((sum,[x,y]) => sum + (x-mx)*(y-my), 0) / xs.reduce((sum,x)=>sum+(x-mx)**2,0);
  const at = (x: number) => Number((my + slope*(x-mx)).toPrecision(10));
  const targets: [number,number][] = [[low,at(low)],[high,at(high)]];
  const xRange = rangeFor(xs, params.xRange), yRange = rangeFor([...ys,...targets.map(p=>p[1])],params.yRange);
  const tolerance = params.tolerance?.trim() ? readNumber(params.tolerance) : (Math.max(...ys)-Math.min(...ys) || 1)*.1;
  if (!xRange || !yRange || !(tolerance > 0)) return null;
  return { observations: points, values: targets.map(p=>"("+p.join(", ")+")"), xRange, yRange, xLabel: params.xLabel || "x", yLabel: params.yLabel || "y", tolerance };
}

export function matchesBestFit(values: string[], expected: string[], tolerance: number): boolean {
  if (values.length !== 2 || expected.length !== 2 || !(tolerance > 0)) return false;
  if (samePlotPoint(values[0], expected[0]) && samePlotPoint(values[1], expected[1])) return true;
  const a=readPlotPoint(values[0]), b=readPlotPoint(values[1]);
  const ends=expected.map(readPlotPoint);
  if (!a || !b || a[0]===b[0] || !ends[0] || !ends[1] || Math.abs(a[0]-b[0]) < Math.abs(ends[0][0]-ends[1][0])*.25) return false;
  return ends.every(point => !!point && Math.abs(a[1]+(point[0]-a[0])*(b[1]-a[1])/(b[0]-a[0])-point[1])<=tolerance);
}
