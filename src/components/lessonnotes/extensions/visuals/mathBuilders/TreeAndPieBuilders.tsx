import { SmartCell } from "../smarttable/SmartCell";

interface Props {
  attrs: Record<string, unknown>;
  onChange: (patch: Record<string, unknown>) => void;
  selected?: boolean;
  board?: boolean;
}

const strings = (value: unknown): string[] => Array.isArray(value) ? value.map((item) => String(item ?? "")) : [];
const inputClass = "min-w-0 rounded border border-current/25 bg-transparent px-2 py-1";
const branchLabels = ["A", "B", "A", "B", "A", "B"];
const nodes: [number, number][] = [[8, 50], [38, 26], [38, 74], [83, 12], [83, 36], [83, 64], [83, 88]];
const parents = [0, 0, 1, 1, 2, 2];

export function ProbabilityTreeBuilder({ attrs, onChange, selected, board }: Props) {
  const stored = strings(attrs.labels);
  const labels = branchLabels.map((fallback, i) => stored[i] || fallback);
  const values = strings(attrs.values);
  return (
    <span className="block w-full max-w-xl">
      <span className="relative block aspect-[2/1]">
        <svg className="h-full w-full overflow-visible" viewBox="0 0 400 200" role="img" aria-label="Two-stage probability tree">
          {parents.map((parent, i) => {
            const [x1, y1] = nodes[parent];
            const [x2, y2] = nodes[i + 1];
            return <line key={i} x1={x1 * 4} y1={y1 * 2} x2={x2 * 4} y2={y2 * 2} stroke="currentColor" strokeWidth="1.5" />;
          })}
          {nodes.map(([x, y], i) => (
            <g key={i}>
              <circle cx={x * 4} cy={y * 2} r="3" fill="currentColor" />
              <text x={x * 4 + 8} y={y * 2 - 6} fontSize="13" fill="currentColor">{i ? labels[i - 1] : "Start"}</text>
            </g>
          ))}
        </svg>
        {parents.map((parent, i) => {
          const [x1, y1] = nodes[parent];
          const [x2, y2] = nodes[i + 1];
          const label = parent ? labels[parent - 1] + " to " + labels[i] : "Start to " + labels[i];
          return (
            <span key={i} className="absolute -translate-x-1/2 -translate-y-1/2 rounded bg-background px-1 text-sm"
              style={{ left: (x1 + x2) / 2 + "%", top: (y1 + y2) / 2 + "%" }}>
              <SmartCell cellKey={Math.floor(i / 2) + ":" + i % 2} ariaLabel={label} value={values[i] ?? ""} placeholder="□"
                preserveText onChange={(next) => onChange({ values: labels.map((_, j) => j === i ? next : values[j] ?? "") })} />
            </span>
          );
        })}
      </span>
      {selected && !board && (
        <span className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
          {labels.map((label, i) => (
            <label key={i} className="grid gap-1">Outcome {i + 1}
              <input className={inputClass} value={stored[i] ?? ""} placeholder={label}
                onChange={(e) => onChange({ labels: labels.map((v, j) => j === i ? e.target.value : v) })} />
            </label>
          ))}
        </span>
      )}
    </span>
  );
}

const palette = ["#5578bd", "#cc6a3d", "#438b79", "#9575b6", "#d29536", "#367c95"];
const point = (degrees: number) => {
  const angle = (degrees - 90) * Math.PI / 180;
  return [100 + 88 * Math.cos(angle), 100 + 88 * Math.sin(angle)];
};


const pointerAngle = (svg: SVGSVGElement, clientX: number, clientY: number): number => {
  const rect = svg.getBoundingClientRect();
  const dx = clientX - (rect.left + rect.width / 2);
  const dy = clientY - (rect.top + rect.height / 2);
  let degrees = Math.atan2(dy, dx) * 180 / Math.PI + 90;
  if (degrees < 0) degrees += 360;
  return degrees;
};

const angleToSlice = (
  degrees: number,
  sectors: { start: number; end: number }[],
  angles: number[],
): number | null => {
  const hit = sectors.findIndex(({ start, end }) => degrees >= start && degrees <= end);
  if (hit >= 0) return hit;
  const empty = angles.findIndex((angle) => angle <= 0);
  return empty >= 0 ? empty : (angles.length ? angles.length - 1 : null);
};

const applySliceAngle = (
  index: number,
  degrees: number,
  sectors: { start: number; end: number }[],
  setAngle: (index: number, next: string) => void,
) => {
  const start = sectors[index]?.start ?? 0;
  let span = degrees - start;
  if (span < 0) span += 360;
  setAngle(index, String(Math.round(Math.min(360, Math.max(0, span)))));
};

export function PieBuilder({ attrs, onChange, selected, board }: Props) {
  const stored = strings(attrs.labels).slice(0, 12);
  const labels = stored.length ? stored : ["A", "B", "C"];
  const values = strings(attrs.values);
  const storedColors = strings(attrs.colors);
  const colors = labels.map((_, i) => /^#[0-9a-f]{6}$/i.test(storedColors[i] ?? "") ? storedColors[i] : palette[i % palette.length]);
  const angles = labels.map((_, i) => {
    const angle = Number(values[i]);
    return Number.isFinite(angle) && angle >= 0 && angle <= 360 ? angle : 0;
  });
  const total = angles.reduce((sum, angle) => sum + angle, 0);
  let start = 0;
  const sectors = angles.map((angle) => {
    const end = Math.min(360, start + angle);
    const sector = { start, end };
    start = end;
    return sector;
  });
  const settings = selected && !board;
  const setAngle = (i: number, next: string) => onChange({
    values: labels.map((_, j) => j === i ? next : values[j] ?? ""),
  });

  return (
    <span className="block w-full max-w-xl">
      <span className="flex flex-wrap items-center gap-4">
        <svg viewBox="0 0 200 200" className="h-48 w-48 touch-none" role="img" aria-label="Pie chart"
          onPointerDown={(event) => {
            if (!board) return;
            const svg = event.currentTarget;
            const slice = angleToSlice(pointerAngle(svg, event.clientX, event.clientY), sectors, angles);
            if (slice == null) return;
            svg.setPointerCapture?.(event.pointerId);
            (svg as SVGSVGElement & { dataset: DOMStringMap }).dataset.dragSlice = String(slice);
            applySliceAngle(slice, pointerAngle(svg, event.clientX, event.clientY), sectors, setAngle);
          }}
          onPointerMove={(event) => {
            if (!board) return;
            const svg = event.currentTarget;
            const raw = svg.dataset.dragSlice;
            if (raw == null) return;
            if (svg.hasPointerCapture && event.pointerId != null && !svg.hasPointerCapture(event.pointerId) && !(event.buttons & 1)) return;
            applySliceAngle(Number(raw), pointerAngle(svg, event.clientX, event.clientY), sectors, setAngle);
          }}
          onPointerUp={(event) => { delete event.currentTarget.dataset.dragSlice; }}
          onPointerCancel={(event) => { delete event.currentTarget.dataset.dragSlice; }}>
          <circle cx="100" cy="100" r="88" fill="none" stroke="currentColor" strokeWidth="2" />
          {sectors.map(({ start, end }, i) => {
            const span = end - start;
            if (span <= 0) return null;
            if (span >= 360) return <circle key={i} cx="100" cy="100" r="88" fill={colors[i]} stroke="currentColor" data-sb-cell={i + ":0"} />;
            return <path key={i} fill={colors[i]} stroke="currentColor" data-sb-cell={i + ":0"}
              d={`M 100 100 L ${point(start).join(" ")} A 88 88 0 ${span > 180 ? 1 : 0} 1 ${point(end).join(" ")} Z`} />;
          })}
        </svg>
        <span className="grid min-w-32 gap-1 text-sm">
          {labels.map((label, i) => (
            <span key={i} className="flex items-center gap-2">
              <span className="h-3 w-3 rounded-sm" style={{ backgroundColor: colors[i] }} aria-hidden="true" />
              {settings ? <input className={`${inputClass} w-24`} aria-label={`Category ${i + 1}`} value={label}
                onChange={(e) => onChange({ labels: labels.map((v, j) => j === i ? e.target.value : v) })} /> :
                <span className="mr-auto">{label}</span>}
              {settings ? <SmartCell cellKey={i + ":0"} ariaLabel={`Angle for ${label}`} value={values[i] ?? ""} placeholder="□"
                onChange={(next) => {
                  if (!next || (Number.isFinite(Number(next)) && Number(next) >= 0 && Number(next) <= 360)) setAngle(i, next);
                }} /> : board ? (
                <input type="range" min={0} max={360} step={1} data-sb-cell={i + ":0"}
                  aria-label={`Angle for ${label}`} className="w-24 accent-current"
                  value={angles[i]} onChange={(e) => setAngle(i, e.target.value)} />
              ) : values[i]}
              {settings || board || values[i] ? (board ? `${angles[i]}°` : "°") : null}
              {settings && (
                <>
                  <input type="color" aria-label={`Colour for ${label}`} value={colors[i]}
                    onChange={(e) => onChange({ colors: colors.map((color, j) => j === i ? e.target.value : color) })} />
                  <button type="button" aria-label={`Remove ${label}`} disabled={labels.length <= 2} onClick={() => onChange({
                    labels: labels.filter((_, j) => i !== j),
                    values: labels.map((_, j) => values[j] ?? "").filter((_, j) => i !== j),
                    colors: colors.filter((_, j) => i !== j),
                  })}>×</button>
                </>
              )}
            </span>
          ))}
          {(settings || board) && <span className={total > 360 + 1e-8 ? "text-destructive" : "text-muted-foreground"}>
            Total {Number(total.toPrecision(9))}° of 360°
          </span>}
          {settings && <button type="button" className="justify-self-start" disabled={labels.length >= 12}
            onClick={() => onChange({ labels: [...labels, "Category " + (labels.length + 1)] })}>Add category</button>}
        </span>
      </span>
    </span>
  );
}
