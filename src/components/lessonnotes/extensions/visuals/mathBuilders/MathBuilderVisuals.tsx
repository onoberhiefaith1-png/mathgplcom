import { SmartCell } from "../smarttable/SmartCell";

interface Props {
  attrs: Record<string, unknown>;
  onChange: (patch: Record<string, unknown>) => void;
  selected?: boolean;
  board?: boolean;
}

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.map((item) => String(item ?? "")) : [];

const controlClass = "min-w-0 rounded border border-current/25 bg-transparent px-2 py-1";

export function VennBuilder({ attrs, onChange, selected, board }: Props) {
  const labels = strings(attrs.labels);
  const values = strings(attrs.values);
  const names = [labels[0] || "A", labels[1] || "B"];
  const regions = [
    { label: names[0] + " only", x: 29, y: 47 },
    { label: "Both sets", x: 50, y: 47 },
    { label: names[1] + " only", x: 71, y: 47 },
    { label: "Outside both sets", x: 86, y: 86 },
  ];
  return (
    <span className="block w-full text-foreground">
      <span className="relative block aspect-[2/1]">
        <svg viewBox="0 0 400 200" className="h-full w-full" role="img" aria-label="Two-set Venn diagram">
          <rect x="8" y="8" width="384" height="184" rx="3" fill="none" stroke="currentColor" />
          <circle cx="150" cy="96" r="75" fill="none" stroke="currentColor" strokeWidth="2" />
          <circle cx="250" cy="96" r="75" fill="none" stroke="currentColor" strokeWidth="2" />
          <text x="98" y="33" textAnchor="end" fill="currentColor">{names[0]}</text>
          <text x="302" y="33" fill="currentColor">{names[1]}</text>
        </svg>
        {regions.map(({ label, x, y }, index) => (
          <span key={label + index} className="absolute w-12 -translate-x-1/2 -translate-y-1/2" style={{ left: x + "%", top: y + "%" }} title={label}>
            <SmartCell cellKey={`0:${index}`} value={values[index] ?? ""} align="center" ariaLabel={label} placeholder="□"
              onChange={(value) => onChange({ values: regions.map((_, i) => i === index ? value : values[i] ?? "") })} />
          </span>
        ))}
      </span>
      {selected && !board && (
        <span className="grid grid-cols-2 gap-2 text-xs">
          {names.map((name, index) => (
            <label key={index} className="grid gap-1">
              {index === 0 ? "Left set" : "Right set"}
              <input className={controlClass} value={labels[index] ?? ""} placeholder={name}
                onChange={(e) => onChange({ labels: names.map((label, i) => i === index ? e.target.value : label) })} />
            </label>
          ))}
        </span>
      )}
    </span>
  );
}

const MAX_BARS = 12;
const barColor = (color?: string) => /^#[0-9a-f]{6}$/i.test(color ?? "") ? color! : "#5578bd";

export function BarBuilder({ attrs, onChange, selected, board }: Props) {
  const names = strings(attrs.labels).slice(0, MAX_BARS);
  const labels = names.length ? names : ["A", "B", "C"];
  const values = strings(attrs.values);
  const colors = strings(attrs.colors);
  const rawMax = Number(attrs.axisMax);
  const max = Number.isFinite(rawMax) && rawMax > 0 ? rawMax : 10;
  const axisLabel = String(attrs.axisLabel ?? "");
  const chartTitle = String(attrs.title ?? "");
  const editableSettings = selected && !board;
  const setValue = (index: number, value: string) => {
    onChange({ values: labels.map((_, i) => i === index ? value : values[i] ?? "") });
  };

  return (
    <span className="block w-full text-foreground">
      {chartTitle && <span className="block text-center font-medium">{chartTitle}</span>}
      {axisLabel && <span className="block text-xs">{axisLabel}</span>}
      <span className="relative grid grid-cols-[3rem_1fr] pt-2">
        <span className="relative h-44 text-right text-[11px] tabular-nums">
          {[0, 1, 2, 3, 4, 5].map((tick) => (
            <span key={tick} className="absolute right-2 translate-y-1/2" style={{ bottom: tick * 20 + "%" }}>
              {Number((tick * max / 5).toPrecision(6))}
            </span>
          ))}
        </span>
        <span className="grid min-w-0 border-l border-current self-start" style={{ gridTemplateColumns: `repeat(${labels.length}, minmax(0, 1fr))` }}>
          {labels.map((label, index) => {
            const value = Number(values[index]);
            const height = Number.isFinite(value) ? Math.min(max, Math.max(0, value)) / max : 0;
            const interactive = board || editableSettings;
            const setHeightFromClientY = (target: HTMLElement, clientY: number) => {
              const bounds = target.getBoundingClientRect();
              if (!bounds.height) return;
              const fraction = Math.min(1, Math.max(0, (bounds.bottom - clientY) / bounds.height));
              setValue(index, String(Math.min(max, Math.round(fraction * max))));
            };
            return (
              <span key={index} className="flex min-w-0 flex-col items-center">
                <button type="button" data-sb-cell={`${index}:0`} className="relative h-44 w-full border-b border-current touch-none"
                  aria-label={`Set bar height for ${label || "category " + (index + 1)}`}
                  aria-valuemin={0} aria-valuemax={max} aria-valuenow={Number.isFinite(value) ? Math.min(max, Math.max(0, value)) : 0}
                  onPointerDown={(event) => {
                    if (!interactive) return;
                    event.currentTarget.setPointerCapture?.(event.pointerId);
                    setHeightFromClientY(event.currentTarget, event.clientY);
                  }}
                  onPointerMove={(event) => {
                    if (!interactive) return;
                    if (event.currentTarget.hasPointerCapture && !event.currentTarget.hasPointerCapture(event.pointerId)) return;
                    if (!(event.buttons & 1) && !event.currentTarget.hasPointerCapture?.(event.pointerId)) return;
                    setHeightFromClientY(event.currentTarget, event.clientY);
                  }}
                  onKeyDown={(event) => {
                    if (!interactive) return;
                    const current = Number(values[index]);
                    const base = Number.isFinite(current) ? current : 0;
                    if (event.key === "ArrowUp" || event.key === "ArrowRight") {
                      event.preventDefault();
                      setValue(index, String(Math.min(max, base + 1)));
                    } else if (event.key === "ArrowDown" || event.key === "ArrowLeft") {
                      event.preventDefault();
                      setValue(index, String(Math.max(0, base - 1)));
                    }
                  }}>
                  {[0, 1, 2, 3, 4, 5].map((tick) => <span key={tick} aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 border-t border-current/20" style={{ bottom: tick * 20 + "%" }} />)}
                  <span aria-hidden="true" className="pointer-events-none absolute inset-x-[16%] bottom-0"
                    style={{ height: height * 100 + "%", backgroundColor: barColor(colors[index]) }} />
                </button>
                <span className="w-full min-w-0 break-words px-0.5 pt-1 text-center text-xs">{label}</span>
                {editableSettings && (
                  <input className={`${controlClass} mt-1 w-full max-w-16 text-center text-xs`}
                    type="number" min="0" max={max} step="any" aria-label={`Height for ${label || "category " + (index + 1)}`}
                    value={values[index] ?? ""} onChange={(e) => {
                      const next = e.target.value;
                      if (!next || (Number(next) >= 0 && Number(next) <= max)) setValue(index, next);
                    }} />
                )}
              </span>
            );
          })}
        </span>
      </span>
      {editableSettings && (
        <span className="mt-3 grid gap-2 text-xs">
          <span className="grid grid-cols-3 gap-2">
            <label className="grid gap-1">Title<input className={controlClass} value={chartTitle} onChange={(e) => onChange({ title: e.target.value })} /></label>
            <label className="grid gap-1">Vertical axis<input className={controlClass} value={axisLabel} onChange={(e) => onChange({ axisLabel: e.target.value })} /></label>
            <label className="grid gap-1">Axis maximum<input className={controlClass} type="number" min="1" value={max}
              onChange={(e) => { if (Number(e.target.value) > 0) onChange({ axisMax: Number(e.target.value) }); }} /></label>
          </span>
          {labels.map((label, index) => (
            <span key={index} className="flex items-center gap-2">
              <input className={`${controlClass} flex-1`} aria-label={`Category ${index + 1}`} value={label}
                onChange={(e) => onChange({ labels: labels.map((name, i) => i === index ? e.target.value : name) })} />
              <input type="color" aria-label={`Bar colour ${index + 1}`} value={barColor(colors[index])}
                onChange={(e) => onChange({ colors: labels.map((_, i) => i === index ? e.target.value : barColor(colors[i])) })} />
              <button type="button" disabled={labels.length <= 1} aria-label={`Remove category ${index + 1}`}
                onClick={() => onChange({
                  labels: labels.filter((_, i) => i !== index),
                  values: labels.map((_, i) => values[i] ?? "").filter((_, i) => i !== index),
                  colors: labels.map((_, i) => barColor(colors[i])).filter((_, i) => i !== index),
                })}>Remove</button>
            </span>
          ))}
          <button type="button" className="justify-self-start" disabled={labels.length >= MAX_BARS}
            onClick={() => onChange({ labels: [...labels, "Category " + (labels.length + 1)] })}>Add category</button>
        </span>
      )}
    </span>
  );
}
