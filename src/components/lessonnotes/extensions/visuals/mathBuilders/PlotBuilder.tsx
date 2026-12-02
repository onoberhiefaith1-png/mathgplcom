import { useState } from "react";
import { bestFitWorking } from "@/lib/lessonnotes/assets/statsWorking";
import { SmartCell } from "../smarttable/SmartCell";
import { plotPointText, plotWorking, readPlotPoint, unorderedPlot, type PlotPoint } from "@/lib/lessonnotes/assets/plotWorking";

interface Props {
  attrs: Record<string, unknown>;
  onChange: (patch: Record<string, unknown>) => void;
  selected?: boolean;
  board?: boolean;
}

const W = 440, H = 260, LEFT = 60, RIGHT = 418, TOP = 25, BOTTOM = 213;
const axis = (value: unknown): PlotPoint =>
  Array.isArray(value) && value.length === 2 && value.every(Number.isFinite) && value[0] < value[1] ? [value[0], value[1]] : [0, 10];
const short = (value: number) => String(Number(value.toPrecision(7)));
const field = "rounded border bg-background px-2 py-1 text-sm";

export function PlotBuilder({ attrs, onChange, selected, board }: Props) {
  const kind = String(attrs.mathBuilder ?? "");
  const bestFit = kind === "bestFitLine";
  const observations: PlotPoint[] = Array.isArray(attrs.observations) ? attrs.observations : [];
  const values = Array.isArray(attrs.values) && attrs.values.length ? attrs.values.slice(0, 20).map(String) : bestFit ? ["", ""] : ["", "", ""];
  const xr = axis(attrs.xRange), yr = axis(attrs.yRange);
  const toX = (x: number) => LEFT + (x - xr[0]) / (xr[1] - xr[0]) * (RIGHT - LEFT);
  const toY = (y: number) => BOTTOM - (y - yr[0]) / (yr[1] - yr[0]) * (BOTTOM - TOP);
  const within = ([x, y]: PlotPoint) => x >= xr[0] && x <= xr[1] && y >= yr[0] && y <= yr[1];
  const points = values.map((value) => {
    const p = readPlotPoint(value);
    return p && within(p) ? [toX(p[0]), toY(p[1])] : null;
  });
  const [active, setActive] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<Record<string, string>>({});
  const settings = selected && !board;
  const interact = board || settings;
  const xLabel = String(attrs.xLabel ?? "x"), yLabel = String(attrs.yLabel ?? "y");
  const defaults = { tolerance: String(attrs.tolerance ?? ""), points: bestFit ? observations.map(p=>p.join(",")).join("; ") : values.filter(Boolean).join("; "), xRange: attrs.xRange ? xr.join(", ") : "", yRange: attrs.yRange ? yr.join(", ") : "", xLabel, yLabel };
  const params = { ...defaults, ...draft };
  const update = (i: number, entry: string) => {
    const point = readPlotPoint(entry);
    if (entry && (!point || !within(point))) {
      setError("Enter coordinates within the visible axes, like (2, 3).");
      return;
    }
    setError("");
    onChange({ values: values.map((old, index) => index === i ? point ? plotPointText(point) : "" : old) });
  };
  const build = () => {
    const model = bestFit ? bestFitWorking(params) : plotWorking(kind, params);
    if (!model) {
      setError("Check the coordinates and axis limits. Line, frequency and cumulative graphs need increasing x values.");
      return;
    }
    setError("");
    setDraft({});
    onChange(model);
  };
  const snap = (fraction: number, range: PlotPoint): number => {
    const span = range[1] - range[0];
    const step = 10 ** Math.floor(Math.log10(span / 10));
    const target = range[0] + fraction * span;
    return Number(Math.min(range[1], Math.max(range[0], Math.round(target / step) * step)).toPrecision(12));
  };
  return (
    <section className="w-full max-w-xl">
      <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" role="img" aria-label={"Graph of " + yLabel + " against " + xLabel}
        onClick={(event) => {
          if (!interact || event.detail === 0) return;
          const box = event.currentTarget.getBoundingClientRect();
          if (!box.width || !box.height) return;
          const x = (event.clientX - box.left) * W / box.width;
          const y = (event.clientY - box.top) * H / box.height;
          const index = active ?? values.findIndex((v) => !v);
          if (index < 0 || x < LEFT - 1 || x > RIGHT + 1 || y < TOP - 1 || y > BOTTOM + 1) return;
          update(index, plotPointText([snap((x - LEFT) / (RIGHT - LEFT), xr), snap((BOTTOM - y) / (BOTTOM - TOP), yr)]));
          setActive(null);
        }}>
        <rect x={LEFT} y={TOP} width={RIGHT - LEFT} height={BOTTOM - TOP} fill="transparent" />
        {Array.from({ length: 6 }, (_, i) => {
          const x = xr[0] + i / 5 * (xr[1] - xr[0]);
          const y = yr[0] + i / 5 * (yr[1] - yr[0]);
          return <g key={i} fontSize="11" fill="currentColor" pointerEvents="none">
            <path d={`M ${toX(x)} ${TOP} V ${BOTTOM} M ${LEFT} ${toY(y)} H ${RIGHT}`}
              stroke="currentColor" strokeOpacity=".22" fill="none" />
            <text textAnchor="middle" x={toX(x)} y={BOTTOM + 14}>{short(x)}</text>
            <text textAnchor="end" x={LEFT - 7} y={toY(y) + 3}>{short(y)}</text>
          </g>;
        })}
        <path d={`M ${toX(Math.min(xr[1], Math.max(0, xr[0])))} ${TOP} V ${BOTTOM} M ${LEFT} ${toY(Math.min(yr[1], Math.max(0, yr[0])))} H ${RIGHT}`}
          stroke="currentColor" strokeWidth="1.5" fill="none" pointerEvents="none" />
        <text x={(LEFT + RIGHT) / 2} y={H - 10} textAnchor="middle" fill="currentColor" fontSize="13">{xLabel}</text>
        <text x={LEFT} y={15} fill="currentColor" fontSize="13">{yLabel}</text>
        {observations.map(([x,y],i)=><circle key={i} data-observed-point cx={toX(x)} cy={toY(y)} r="3.5" fill="#344860" />)}
        {!unorderedPlot(kind) && points.map((p, i) => {
          const q = points[i - 1];
          if (!p || !q) return null;
          const mid = (p[0] + q[0]) / 2;
          const next = kind === "ogive" ? `C ${mid} ${q[1]} ${mid} ${p[1]} ${p[0]} ${p[1]}` : `L ${p[0]} ${p[1]}`;
          return <path key={i} data-plot-segment d={`M ${q[0]} ${q[1]} ${next}`} stroke="#2753a1" strokeWidth="2" fill="none" />;
        })}
        {points.map((p, i) => p && <circle key={i} data-plot-point cx={p[0]} cy={p[1]} r="4" fill="#2753a1" stroke="white" />)}
      </svg>
      {interact && <div className="flex flex-wrap gap-2 px-2 pb-2 text-xs">
        {values.map((v, i) => <span key={i} className={`inline-flex items-center gap-1 rounded border px-1.5 ${active === i ? "border-primary" : ""}`}
          onFocus={() => setActive(i)} onPointerDown={() => setActive(i)}>
          <span>{i + 1}.</span><SmartCell cellKey={i + ":0"} value={v} placeholder="(x, y)" preserveText
            ariaLabel={"Point " + (i + 1)} onChange={(next) => update(i, next)} />
        </span>)}
      </div>}
      {settings && <div className="grid gap-2 border-t p-2 text-xs">
        <label className="grid gap-1">Points (x,y; x,y)<input className={field} value={params.points}
          onChange={(e) => setDraft({ ...draft, points: e.target.value })} /></label>
        <div className="grid grid-cols-2 gap-2">
          {([["xLabel", "Horizontal axis"], ["yLabel", "Vertical axis"], ["xRange", "Horizontal min, max"], ["yRange", "Vertical min, max"]] as const).map(([k, label]) =>
            <label className="grid gap-1" key={k}>{label}<input className={field} value={params[k]}
              onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} /></label>)}
        </div>
        {bestFit && <label className="grid gap-1">Vertical tolerance (optional)<input className={field} value={params.tolerance}
          onChange={e=>setDraft({...draft,tolerance:e.target.value})} /></label>}
        <button type="button" className="w-fit rounded border px-2 py-1" onClick={build}>Build graph</button>
      </div>}
      {error && <p role="alert" className="px-2 text-xs text-destructive">{error}</p>}
    </section>
  );
}
