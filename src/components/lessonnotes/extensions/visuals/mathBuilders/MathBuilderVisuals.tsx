import { useState } from "react";
import { SmartCell } from "../smarttable/SmartCell";
import { VennDiagramSvg } from "./VennDiagramSvg";
import {
  VENN_REGIONS,
  VENN_SHADE_COLOURS,
  VENN_SPOTS,
  VENN_UNIVERSAL_KEY,
  VENN_UNIVERSAL_PREFIX,
  normalizeVennShading,
  parseVennUniversal,
  vennNames,
  vennRegionLabel,
  type VennRegion,
} from "@/lib/lessonnotes/assets/vennWorking";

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
  const names = vennNames(attrs);
  const shading = normalizeVennShading(attrs.shading);
  const universal = typeof attrs.universal === "string" ? attrs.universal : "";
  // NB-29: the universal set is always there — a fixed "ξ =" label and one
  // value placeholder, exactly like a region value. A blank value still shows
  // ξ and its box; typing a number makes it a placeable Floating Number.
  const parsedUniversal = parseVennUniversal(universal);
  const universalPrefix = (universal ? parsedUniversal.prefix : "") || VENN_UNIVERSAL_PREFIX;
  const universalValue = parsedUniversal.placeable ? parsedUniversal.value : "";
  const writeUniversal = (prefix: string, value: string) => {
    const p = prefix.trim() || VENN_UNIVERSAL_PREFIX;
    const v = String(value ?? "").trim();
    onChange({ universal: v ? `${p} ${v}` : p });
  };
  const [shadeRegion, setShadeRegion] = useState<VennRegion>("both");
  const [shadeColour, setShadeColour] = useState<string>(VENN_SHADE_COLOURS[0]);
  const regions = VENN_REGIONS.map((region, index) => ({
    label: vennRegionLabel(region, names),
    ...VENN_SPOTS[`0:${index}`],
  }));
  const applyShade = () => onChange({ shading: { ...shading, [shadeRegion]: shadeColour } });
  const clearShade = (region: VennRegion) => {
    const next = { ...shading };
    delete next[region];
    onChange({ shading: next });
  };
  return (
    <span className="block w-full text-foreground" data-venn-builder>
      <span className="relative block aspect-[2/1]">
        <VennDiagramSvg names={names} shading={shading} universalText={board ? universal : undefined} />
        {!board && (
          <span className="absolute inline-flex items-center gap-1 rounded bg-white/70 px-1 text-sm" style={{ right: "3%", top: "5%" }}
            data-venn-universal title="Universal set">
            <span data-venn-universal-prefix>{universalPrefix}</span>
            <span className="inline-flex min-w-[2.5rem] justify-center rounded border border-dashed border-slate-500 bg-white" data-venn-universal-box>
              <SmartCell cellKey={VENN_UNIVERSAL_KEY} value={universalValue} align="center" ariaLabel="Universal set value" placeholder="□"
                onChange={(value) => writeUniversal(universalPrefix, value)} />
            </span>
          </span>
        )}
        {regions.map(({ label, x, y }, index) => (
          <span key={label + index} className="absolute w-12 -translate-x-1/2 -translate-y-1/2" style={{ left: x + "%", top: y + "%" }} title={label}>
            <SmartCell cellKey={`0:${index}`} value={values[index] ?? ""} align="center" ariaLabel={label} placeholder="□"
              onChange={(value) => onChange({ values: regions.map((_, i) => i === index ? value : values[i] ?? "") })} />
          </span>
        ))}
      </span>
      {selected && !board && (
        <span className="mt-2 grid gap-2 text-xs">
          <label className="grid gap-1" data-venn-universal-label-field>
            Universal set label
            <input className={controlClass} value={universalPrefix} placeholder={VENN_UNIVERSAL_PREFIX}
              data-venn-universal-label
              onChange={(e) => writeUniversal(e.target.value, universalValue)} />
          </label>
          <span className="grid grid-cols-2 gap-2">
            {names.map((name, index) => (
              <label key={index} className="grid gap-1">
                {index === 0 ? "Left set" : "Right set"}
                <input className={controlClass} value={labels[index] ?? ""} placeholder={name}
                  onChange={(e) => onChange({ labels: names.map((label, i) => i === index ? e.target.value : label) })} />
              </label>
            ))}
          </span>
          <span className="flex flex-wrap items-center gap-2" data-venn-shading-controls>
            <span className="font-medium">Shade</span>
            <select data-venn-shade-region className={controlClass} value={shadeRegion}
              onChange={(e) => setShadeRegion(e.target.value as VennRegion)}>
              {VENN_REGIONS.map((region) => (
                <option key={region} value={region}>{vennRegionLabel(region, names)}</option>
              ))}
            </select>
            {VENN_SHADE_COLOURS.map((colour) => (
              <button key={colour} type="button" aria-label={`Colour ${colour}`}
                className="h-5 w-5 rounded-full border"
                style={{ background: colour, borderColor: colour === shadeColour ? "currentColor" : "transparent", borderWidth: 2 }}
                onClick={() => setShadeColour(colour)} />
            ))}
            <input type="color" data-venn-shade-colour aria-label="Custom colour" className="h-6 w-8 cursor-pointer bg-transparent"
              value={shadeColour} onChange={(e) => setShadeColour(e.target.value)} />
            <button type="button" data-venn-shade-apply className="rounded border border-current/30 px-2 py-1" onClick={applyShade}>
              Apply
            </button>
            {shading[shadeRegion] && (
              <button type="button" className="rounded border border-current/30 px-2 py-1" onClick={() => clearShade(shadeRegion)}>
                Clear region
              </button>
            )}
            <button type="button" data-venn-shade-reset className="rounded border border-current/30 px-2 py-1"
              onClick={() => onChange({ shading: {} })} disabled={!Object.keys(shading).length}>
              Reset shading
            </button>
          </span>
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
