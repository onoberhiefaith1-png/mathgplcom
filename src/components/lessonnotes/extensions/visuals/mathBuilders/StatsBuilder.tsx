import { useState } from "react";
import { SmartCell } from "../smarttable/SmartCell";
import { canonicalLeaves, intervalEndpoint, readNumber, statsWorking } from "@/lib/lessonnotes/assets/statsWorking";

interface Props {
  attrs: Record<string, unknown>;
  onChange: (patch: Record<string, unknown>) => void;
  selected?: boolean;
  board?: boolean;
}

const defaults: Record<string, string[]> = {
  histogram: ["0–1", "1–2", "2–3"], pictogram: ["A","B","C"], dotPlot: ["1","2","3"],
  boxPlot: ["Minimum","Lower quartile","Median","Upper quartile","Maximum"],
  stemLeaf: ["1","2","3"], numberLine: ["Point 1","Point 2","Point 3"],
};
const strings = (value: unknown): string[] => Array.isArray(value) ? value.map(String) : [];
const fields: Record<string, [string,string][]> = {
  histogram: [["boundaries","Class boundaries"],["frequencies","Frequencies"],["axisMax","Density axis maximum (optional)"]],
  pictogram: [["labels","Categories"],["counts","Counts"],["key","Each symbol represents"]],
  dotPlot: [["labels","Number-line values"],["counts","Counts"]],
  boxPlot: [["summary","Minimum | Lower quartile | Median | Upper quartile | Maximum"],["axisRange","Axis min,max (optional)"]],
  stemLeaf: [["stems","Stems"],["leaves","Sorted leaves for each stem, separated by |"],["key","Key (optional)"]],
  numberLine: [["points","Points"],["interval","Or interval, for example [2 | 5)"],["axisRange","Axis min,max (optional)"]],
};
const trimmed = (value: number) => Number(value.toPrecision(7));
const W = 440, LEFT = 48, RIGHT = 420;
const INK = "#2754a2";

export function StatsBuilder({ attrs, onChange, selected, board }: Props) {
  const kind = String(attrs.mathBuilder ?? "");
  const sourceLabels = strings(attrs.labels);
  const labels = sourceLabels.length ? sourceLabels : defaults[kind] ?? [];
  const sourceValues = strings(attrs.values);
  const values = labels.map((_, i) => sourceValues[i] ?? "");
  const [active, setActive] = useState<number | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const numbers = values.map(readNumber);
  const boundaries = Array.isArray(attrs.boundaries) ? attrs.boundaries.map(Number) : [0,1,2,3];
  const frequencies = strings(attrs.frequencies);
  const interval = attrs.interval === true;
  const endpoints = values.map(intervalEndpoint);
  const range = Array.isArray(attrs.axisRange) && attrs.axisRange.length === 2 ? attrs.axisRange.map(Number)
    : kind === "histogram" ? [boundaries[0], boundaries.at(-1)!] : [0, 10];
  const axisMax = Number(attrs.axisMax) || 10;
  const key = Number(attrs.key) || 1;
  const x = (value: number) => LEFT + (value - range[0]) * (RIGHT - LEFT) / (range[1] - range[0]);
  const inRange = (n: number) => Number.isFinite(n) && n >= range[0] && n <= range[1];
  const settings = selected && !board;
  const interact = board || settings;
  const params = {
    labels: labels.join(" | "), counts: values.join(" | "), stems: labels.join(" | "), leaves: values.join(" | "),
    boundaries: boundaries.join(" | "), frequencies: frequencies.join(" | "), axisMax: attrs.axisMax ? String(axisMax) : "",
    key: String(attrs.key ?? (kind === "pictogram" ? 2 : "")), summary: values.join(" | "),
    points: interval ? "" : values.join(" | "), interval: interval ? values.join(" | ") : "",
    axisRange: attrs.axisRange ? range.join(", ") : "", ...draft,
  };
  const build = () => {
    const data = statsWorking(kind, params);
    if (!data) {
      setError("Check the values and their order against the field labels.");
      return;
    }
    setError("");
    setDraft({});
    onChange(data);
  };
  const change = (i: number, value: string) => {
    const n = readNumber(value);
    const fit = kind === "stemLeaf" ? !!canonicalLeaves(value) : interval ? inRange(intervalEndpoint(value)?.number ?? NaN) :
      kind === "boxPlot" || kind === "numberLine" ? inRange(n) :
      kind === "histogram" ? n >= 0 && n <= axisMax :
      Number.isInteger(n) && n >= 0 && (kind === "pictogram" ? n / key <= 30 : n <= 30);
    if (value && !fit) {
      setError(kind === "stemLeaf" ? "Enter the leaves in ascending order, keeping duplicates." :
        interval ? "Use a bracket for a closed end or a parenthesis for an open end." : "Enter a value within the chart limits.");
      return;
    }
    setError("");
    onChange({ values: values.map((v,j) => i === j ? value : v) });
  };
  const ticks = kind === "histogram" ? boundaries : Array.from({ length: 6 }, (_, i) => range[0] + i * (range[1] - range[0]) / 5);
  const axis = (y: number) => <>
    <path d={`M ${LEFT} ${y} H ${RIGHT}`} stroke="currentColor" />
    {ticks.map(t=><g key={t} fill="currentColor" fontSize="11">
      <path d={`M ${x(t)} ${y-4} V ${y+4}`} stroke="currentColor" />
      <text x={x(t)} y={y+18} textAnchor="middle">{trimmed(t)}</text>
    </g>)}
  </>;
  const control = (i: number) => <SmartCell cellKey={i+":0"} value={values[i]} placeholder="□" ariaLabel={labels[i]}
    preserveText={kind === "stemLeaf" || interval} onChange={(value) => change(i,value)} />;
  const endpointText = (i: number, coordinate: string, closed: boolean) =>
    i === 0 ? (closed ? "[" : "(") + coordinate : coordinate + (closed ? "]" : ")");
  const h = kind === "histogram" ? 220 : kind === "dotPlot" ? 175 : 105;

  return <span className="block w-full max-w-xl">
    {kind === "pictogram" ? <span className="block px-2">
      <span className="block text-sm">● = {key}</span>
      {labels.map((label,i)=><span key={i} className="flex flex-wrap items-center gap-1 border-t py-1 text-sm">
        <span className="w-20">{label}</span>
        {Array.from({length: Math.min(30,Math.ceil((numbers[i]||0)/key))},(_,j)=><span key={j} aria-hidden="true"
          className="inline-block h-4 w-4 rounded-full border" style={{background:`linear-gradient(90deg,${INK} ${Math.min(1,numbers[i]/key-j)*100}%,transparent 0)`}} />)}
      </span>)}
    </span> : kind === "stemLeaf" ? <span className="block px-2">
      <table className="border-collapse text-sm"><thead><tr><th className="px-3" scope="col">Stem</th><th className="border-l px-3 text-left" scope="col">Leaves</th></tr></thead>
        <tbody>{labels.map((label,i)=><tr key={i}>
          <th scope="row" className="px-3 text-right">{label}</th>
          <td className="border-l px-3 font-mono">{interact ? control(i) : values[i]}</td>
        </tr>)}</tbody>
      </table>
      <span className="block text-xs">{String(attrs.key ?? "")}</span>
    </span> : <svg viewBox={`0 0 ${W} ${h}`} className="block w-full" role="img" aria-label={kind}
      onClick={event=>{
        if (!interact || event.detail === 0 || kind === "boxPlot") return;
        const rect=event.currentTarget.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const px=(event.clientX-rect.left)*W/rect.width;
        const py=(event.clientY-rect.top)*h/rect.height;
        if (px<LEFT || px>RIGHT) return;
        const value=range[0]+(px-LEFT)*(range[1]-range[0])/(RIGHT-LEFT);
        if (kind === "histogram") {
          const i=boundaries.findIndex((a,j)=>value>=a && value<boundaries[j+1]);
          if (i>=0 && py>=20 && py<=180) change(i,String(Math.round((180-py)*axisMax/160*10)/10));
        } else if (kind === "dotPlot") {
          const i=labels.map(readNumber).reduce((best,v,j)=>Math.abs(v-value)<Math.abs(readNumber(labels[best])-value)?j:best,0);
          change(i,String(Math.min(30,(numbers[i]||0)+1)));
        } else {
          const i=active ?? values.findIndex(v=>!v);
          if (i<0) return;
          const snapped=String(Math.min(range[1],Math.max(range[0],Math.round(value*10)/10)));
          change(i, interval ? endpointText(i, snapped, endpoints[i]?.closed ?? false) : snapped);
          setActive(null);
        }
      }}>
      <rect width={W} height={h} fill="transparent" />
      {kind === "histogram" ? <>
        <text x={LEFT} y="14" fill="currentColor" fontSize="12">Frequency density</text>
        {[0,1,2,3,4].map(i=><g key={i} fill="currentColor" fontSize="11"><path d={`M ${LEFT} ${180-i*40} H ${RIGHT}`} stroke="currentColor" strokeOpacity=".22" />
          <text x={LEFT-6} y={184-i*40} textAnchor="end">{trimmed(i*axisMax/4)}</text></g>)}
        {numbers.map((n,i)=>Number.isFinite(n)&&<rect data-histogram-bin key={i} x={x(boundaries[i])} y={180-n/axisMax*160}
          width={x(boundaries[i+1])-x(boundaries[i])} height={n/axisMax*160} fill={INK} fillOpacity=".68" stroke={INK} />)}
        {axis(180)}
      </> : kind === "dotPlot" ? <>
        {axis(135)}
        {labels.map((label,i)=>Array.from({length: Math.min(30,numbers[i]||0)},(_,j)=><circle key={i+":"+j}
          cx={x(readNumber(label))} cy={130-j*Math.min(11,118/Math.max(1, ...numbers.filter(Number.isFinite)))} r="3" fill={INK} />))}
      </> : kind === "boxPlot" ? <>
        {axis(69)}
        {Number.isFinite(numbers[1]) && Number.isFinite(numbers[3]) && numbers[1]<=numbers[3] &&
          <rect x={x(numbers[1])} y="18" width={x(numbers[3])-x(numbers[1])} height="28" fill="#dce8ff" stroke={INK} />}
        {[[0,1],[3,4]].map(([a,b])=>Number.isFinite(numbers[a])&&Number.isFinite(numbers[b])&&
          <path key={a} d={`M ${x(numbers[a])} 32 H ${x(numbers[b])}`} stroke={INK} />)}
        {[0,2,4].map(i=>Number.isFinite(numbers[i])&&<path key={i}
          d={`M ${x(numbers[i])} ${i===2?18:24} V ${i===2?46:40}`} stroke={INK} strokeWidth="2" />)}
      </> : <>
        {axis(50)}
        {interval && endpoints[0] && endpoints[1] && <path d={`M ${x(endpoints[0].number)} 50 H ${x(endpoints[1].number)}`} stroke={INK} strokeWidth="3" />}
        {(interval ? endpoints : numbers.map(number=>({number,closed:true}))).map((end,i)=>end && Number.isFinite(end.number)&&
          <circle key={i} cx={x(end.number)} cy="50" r="5" fill={end.closed?INK:"white"} stroke={INK} strokeWidth="2" />)}
      </>}
    </svg>}
    {kind === "histogram" && interact && <span className="block px-2 pb-1 text-xs">Density = frequency ÷ class width</span>}
    {kind !== "stemLeaf" && (interact || kind === "histogram") && <span className="flex flex-wrap gap-2 px-2 pb-2 text-xs">
      {labels.map((label, i) => {
        const endpoint = endpoints[i];
        return <span key={i} className="flex items-center gap-1 rounded border px-1.5" onFocus={() => setActive(i)} onPointerDown={() => setActive(i)}>
          <span>{label}{frequencies[i] && " (frequency " + frequencies[i] + ")"}</span>
          {interact && control(i)}
          {interact && interval && endpoint && <button type="button" data-sb-cell={i + ":0"} aria-pressed={endpoint.closed}
            aria-label={labels[i] + " closed"} className="rounded border px-1"
            onClick={() => change(i, endpointText(i, String(endpoint.number), !endpoint.closed))}>
            {endpoint.closed ? "Closed" : "Open"}
          </button>}
        </span>;
      })}
    </span>}
    {settings && <span className="grid gap-2 border-t p-2 text-xs">
      {(fields[kind]??[]).map(([k,label])=><label key={k} className="grid gap-1">{label}
        <input className="rounded border bg-background px-2 py-1" value={params[k as keyof typeof params]}
          onChange={e=>setDraft({...draft,[k]:e.target.value})} />
      </label>)}
      <button type="button" className="w-fit rounded border px-2 py-1" onClick={build}>Build activity</button>
    </span>}
    {error && <span role="alert" className="block px-2 text-xs text-destructive">{error}</span>}
  </span>;
}
