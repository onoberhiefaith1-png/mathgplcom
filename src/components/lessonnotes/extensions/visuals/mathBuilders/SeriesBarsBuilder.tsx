import { useState } from "react";
import { SmartCell } from "../smarttable/SmartCell";
import { seriesBarsWorking } from "@/lib/lessonnotes/assets/plotWorking";

interface Props {
  attrs: Record<string, unknown>;
  onChange: (patch: Record<string, unknown>) => void;
  selected?: boolean;
  board?: boolean;
}

const palette = ["#2753a1", "#a85722", "#21776f", "#763e94", "#9e3f62", "#52612a"];
const W = 440, H = 242, LEFT = 56, RIGHT = 422, TOP = 24, BOTTOM = 207;
const names = (value: unknown, defaults: string[]) =>
  Array.isArray(value) && value.length ? value.map(String) : defaults;

export function SeriesBarsBuilder({ attrs, onChange, selected, board }: Props) {
  const kind = String(attrs.mathBuilder ?? "");
  const stacked = kind === "stackedBarChart";
  const categories = names(attrs.categories, ["A", "B", "C"]);
  const series = names(attrs.series, ["Series 1", "Series 2"]);
  const source = Array.isArray(attrs.values) ? attrs.values : [];
  const values = categories.map((_, r) => series.map((_, c) => String(source[r]?.[c] ?? "")));
  const amount = (value: string): number => Number(value) >= 0 && Number.isFinite(Number(value)) ? Number(value) : 0;
  const limit = Number(attrs.axisMax);
  const max = Number.isFinite(limit) && limit > 0 ? limit : 10;
  const yLabel = String(attrs.yLabel ?? "Value");
  const settings = selected && !board;
  const interact = board || settings;
  const [active, setActive] = useState<[number, number] | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const teacherFields = {
    categories: categories.join(" | "),
    series: series.join(" | "),
    heights: source.length ? values.map(row => row.join(" | ")).join("; ") : "",
    axisMax: attrs.axisMax ? String(max) : "",
    yLabel,
    ...draft,
  };
  const groupWidth = (RIGHT - LEFT) / categories.length;
  const barWidth = groupWidth * .76 / (stacked ? 1 : series.length);
  const x = (r: number, c: number) => LEFT + r * groupWidth + groupWidth * .12 + (stacked ? 0 : c * barWidth);
  const offset = (r: number, c: number) => stacked ? values[r].slice(0, c).reduce((sum, v) => sum + amount(v), 0) : 0;
  const y = (height: number) => BOTTOM - (BOTTOM - TOP) * Math.min(max, height) / max;
  const changeValue = (r: number, c: number, value: string) => {
    if (value && (!Number.isFinite(Number(value)) || Number(value) < 0 || Number(value) > max)) {
      setError("Enter a height between zero and the axis maximum.");
      return;
    }
    setError("");
    onChange({ values: values.map((row, i) => row.map((v, j) => i === r && j === c ? value : v)) });
  };
  const build = () => {
    const result = seriesBarsWorking(kind, teacherFields);
    if (!result) {
      setError("Give one height per series and category. For stacks, the axis must fit each category total.");
      return;
    }
    setError("");
    setDraft({});
    onChange(result);
  };
  return (
    <span className="block w-full max-w-xl">
      <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" role="img" aria-label={stacked ? "Stacked bar chart" : "Multiple bar chart"}
        onClick={(event) => {
          if (!interact || !active || event.detail === 0) return;
          const bounds = event.currentTarget.getBoundingClientRect();
          const horizontal = (event.clientX - bounds.left) * W / bounds.width;
          const vertical = (event.clientY - bounds.top) * H / bounds.height;
          if (!bounds.height || horizontal < LEFT || horizontal > RIGHT || vertical < TOP || vertical > BOTTOM) return;
          const [r, c] = active;
          if (Math.floor((horizontal - LEFT) / groupWidth) !== r) return;
          const height = (BOTTOM - vertical) * max / (BOTTOM - TOP) - offset(r, c);
          changeValue(r, c, String(Math.min(max, Math.max(0, Math.round(height)))));
          setActive(null);
        }}>
        <rect x={LEFT} y={TOP} width={RIGHT - LEFT} height={BOTTOM - TOP} fill="transparent" />
        {Array.from({ length: 6 }, (_, i) => {
          const height = i * max / 5;
          return <g key={i} fontSize="11" fill="currentColor" pointerEvents="none">
            <line x1={LEFT} y1={y(height)} x2={RIGHT} y2={y(height)} stroke="currentColor" strokeOpacity=".22" />
            <text x={LEFT - 8} y={y(height) + 3} textAnchor="end">{Number(height.toPrecision(6))}</text>
          </g>;
        })}
        <path d={`M ${LEFT} ${TOP} V ${BOTTOM} H ${RIGHT}`} stroke="currentColor" fill="none" />
        <text x={LEFT} y={16} fill="currentColor" fontSize="13">{yLabel}</text>
        {categories.map((category, r) => <g key={r}>
          <text x={LEFT + groupWidth * (r + .5)} y={BOTTOM + 18} textAnchor="middle" fill="currentColor" fontSize="11">{category}</text>
          {series.map((name, c) => {
            const bottom = offset(r, c);
            const height = amount(values[r][c]);
            return height > 0 && <rect key={name + c} data-series-bar={r + ":" + c}
              x={x(r, c)} y={y(bottom + height)} width={Math.max(1, barWidth - 1)}
              height={Math.max(0, y(bottom) - y(bottom + height))} fill={palette[c]} />;
          })}
        </g>)}
      </svg>
      <span className="flex flex-wrap gap-3 px-2 pb-2 text-xs">
        {series.map((name, c) => <span key={c} className="inline-flex items-center gap-1">
          <span aria-hidden="true" className="h-3 w-3 rounded-sm" style={{ background: palette[c] }} />{name}
        </span>)}
      </span>
      {interact && <span className="block overflow-x-auto px-2 pb-2">
        <table className="w-full border-collapse text-xs">
          <thead><tr><th scope="col" className="text-left">Category</th>{series.map((name, c) => <th key={c} scope="col">{name}</th>)}</tr></thead>
          <tbody>{categories.map((name, r) => <tr key={r} className="border-t">
            <th scope="row" className="text-left">{name}</th>
            {series.map((label, c) => <td key={c} className="text-center"
              onFocus={() => setActive([r,c])} onPointerDown={() => setActive([r,c])}>
              <SmartCell cellKey={r + ":" + c} placeholder="□" value={values[r][c]}
                ariaLabel={name + ", " + label} onChange={(value) => changeValue(r, c, value)} />
            </td>)}
          </tr>)}</tbody>
        </table>
      </span>}
      {settings && <span className="grid gap-2 border-t p-2 text-xs">
        {([["categories","Categories (use |)"],["series","Series (use |)"],["heights","Heights (| between series, ; between categories)"],
          ["axisMax","Axis maximum"],["yLabel","Vertical axis"]] as const).map(([key,label]) =>
          <label className="grid gap-1" key={key}>{label}
            <input className="rounded border bg-background px-2 py-1" value={teacherFields[key]}
              onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} />
          </label>
        )}
        <button type="button" className="w-fit rounded border px-2 py-1" onClick={build}>Build chart</button>
      </span>}
      {error && <span role="alert" className="block px-2 text-xs text-destructive">{error}</span>}
    </span>
  );
}
