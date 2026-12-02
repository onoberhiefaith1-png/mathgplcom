import { useId, useState } from "react";
import { SmartCell } from "../smarttable/SmartCell";
import { factorTreeWorking, mappingWorking } from "@/lib/lessonnotes/assets/relationshipWorking";
import { branchingWorking } from "@/lib/lessonnotes/assets/classificationWorking";

interface Props {
  attrs: Record<string, unknown>;
  onChange: (patch: Record<string, unknown>) => void;
  selected?: boolean;
  board?: boolean;
}

const strings = (value: unknown): string[] => Array.isArray(value) ? value.map(String) : [];
const field = "min-w-24 rounded border bg-background px-2 py-1";

export function FactorTreeBuilder({ attrs, onChange, selected, board }: Props) {
  const branching = attrs.mathBuilder === "mathBranching";
  const edges = strings(attrs.edges);
  const [rules, setRules] = useState<string | null>(null);
  const branchRules = rules ?? String(attrs.branches ?? "");
  const values = strings(attrs.values);
  const raw = Array.isArray(attrs.parents) ? attrs.parents.map(Number) : [];
  const parents = raw.length && raw[0] === -1 && raw.every((p, i) => i === 0 || (Number.isInteger(p) && p >= 0 && p < i))
    ? raw : [-1, 0, 0];
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState("");
  const children = parents.map((_, i) => parents.flatMap((parent, j) => parent === i ? [j] : []));
  const points = parents.map(() => ({ x: 0, depth: 0 }));
  let leaves = 0;
  const visit = (node: number, depth: number): number => {
    const branches = children[node];
    const junctions = branches.map((child) => visit(child, depth + 1));
    const x = junctions.length ? (junctions[0] + junctions[junctions.length - 1]) / 2 : leaves++;
    points[node] = { x, depth };
    return x;
  };
  visit(0, 0);
  const width = Math.max(250, leaves * 65);
  const height = 70 + Math.max(...points.map((point) => point.depth)) * 64;
  const x = (node: number) => (points[node].x + 0.5) / leaves * width;
  const y = (node: number) => 26 + points[node].depth * 64;
  const build = () => {
    const data = branching ? branchingWorking({ start: draft ?? values[0] ?? "", branches: branchRules })
      : factorTreeWorking(draft ?? values[0]);
    if (!data) {
      setError(branching ? "Enter a starting number and operations with earlier parent nodes." : "Enter a composite whole number, such as 84.");
      return;
    }
    setDraft(null);
    setError("");
    onChange(data);
  };
  return (
    <span className="block max-w-full overflow-x-auto">
      <span className="relative block" style={{ width, height }}>
        <svg role="img" aria-label={branching ? "Mathematical branching" : "Factor tree"} viewBox={`0 0 ${width} ${height}`} className="absolute inset-0 h-full w-full">
          {parents.map((parent, node) => parent < 0 ? null :
            <g key={node}>
              <line x1={x(parent)} y1={y(parent)} x2={x(node)} y2={y(node)} stroke="currentColor" />
              {branching && <text x={(x(parent) + x(node)) / 2 + 4} y={(y(parent) + y(node)) / 2}
                className="[paint-order:stroke] fill-current stroke-background" strokeWidth={4} fontSize={12}>{edges[node]}</text>}
            </g>)}
        </svg>
        {parents.map((_, node) => (
          <span key={node} className="absolute min-w-8 -translate-x-1/2 -translate-y-1/2 rounded border border-current/30 bg-background text-center"
            style={{ left: x(node), top: y(node) }}>
            <SmartCell cellKey={node + ":0"} value={values[node] ?? ""} ariaLabel={node ? (branching ? "Branch result " : "Factor ") + node : "Starting number"}
              placeholder="□" onChange={(value) => onChange({ values: parents.map((_, i) => i === node ? value : values[i] ?? "") })} />
          </span>
        ))}
      </span>
      {selected && !board && (
        <span className="flex flex-wrap items-end gap-2 text-xs">
          <label className="grid gap-1">Starting number
            <input className={field} value={draft ?? values[0] ?? ""} onChange={(e) => setDraft(e.target.value)} />
          </label>
          {branching && <label className="grid gap-1">Branch operations
            <input className={field} value={branchRules} placeholder="1:+3 | 1:×2 | 2:−1" onChange={(e) => setRules(e.target.value)} />
          </label>}
          <button type="button" onClick={build} className="rounded border px-2 py-1">Build tree</button>
          {error && <span role="alert" className="w-full">{error}</span>}
        </span>
      )}
    </span>
  );
}

export function MappingBuilder({ attrs, onChange, selected, board }: Props) {
  const domain = strings(attrs.domain);
  const targets = strings(attrs.targets);
  const values = strings(attrs.values);
  const sources = domain.length ? domain : ["A", "B"];
  const destinations = targets.length ? targets : ["1", "2"];
  const [draft, setDraft] = useState<{ domain: string; range: string; outputs: string } | null>(null);
  const [focused, setFocused] = useState<number | null>(null);
  const [error, setError] = useState("");
  const marker = useId();
  const height = Math.max(180, 40 + Math.max(sources.length, destinations.length) * 42);
  const y = (i: number, size: number) => (i + 0.5) / size * (height - 30) + 15;
  const yPercent = (i: number, size: number) => y(i, size) / height * 100 + "%";
  const settings = selected && !board;
  const entries = draft ?? { domain: domain.join(" | "), range: targets.join(" | "), outputs: values.join(" | ") };
  const setOutput = (index: number, value: string) => {
    if (value && !destinations.includes(value)) return;
    onChange({ values: sources.map((_, i) => i === index ? value : values[i] ?? "") });
  };
  const build = () => {
    const data = mappingWorking(entries.domain, entries.range, entries.outputs);
    if (!data) {
      setError("Give each input one output from the target list. Use | to separate items.");
      return;
    }
    setDraft(null);
    setError("");
    onChange(data);
  };
  return (
    <span className="block w-full max-w-lg">
      <span className="relative block" style={{ height }}>
        <svg role="img" aria-label="Mapping diagram" viewBox={`0 0 500 ${height}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
          <defs><marker id={marker} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
            <path d="M 0 0 L 10 5 L 0 10 Z" fill="currentColor" />
          </marker></defs>
          {sources.map((_, i) => {
            const target = destinations.indexOf(values[i]);
            return target < 0 ? null : <line key={i} x1="190" y1={y(i, sources.length)} x2="398" y2={y(target, destinations.length)}
              stroke="currentColor" markerEnd={`url(#${marker})`} />;
          })}
        </svg>
        {sources.map((label, i) => (
          <span key={i} className="absolute left-0 flex w-[38%] -translate-y-1/2 items-center justify-between gap-1 rounded border bg-background px-2"
            style={{ top: yPercent(i, sources.length) }}
            onPointerDown={() => setFocused(i)} onFocus={() => setFocused(i)}>
            <span className="truncate" title={label}>{label}</span>
            <SmartCell cellKey={i + ":0"} value={values[i] ?? ""} preserveText placeholder="□" ariaLabel={`Output for ${label}`}
              onChange={(value) => setOutput(i, value)} />
          </span>
        ))}
        {destinations.map((label, i) => (
          <button type="button" key={i} className="absolute left-[80%] w-[19%] -translate-y-1/2 truncate rounded border bg-background text-center"
            style={{ top: yPercent(i, destinations.length) }} disabled={focused === null}
            onClick={() => { if (focused !== null) setOutput(focused, label); }} title={label}>
            {label}
          </button>
        ))}
      </span>
      {settings && (
        <span className="flex flex-wrap items-end gap-2 text-xs">
          {(["domain", "range", "outputs"] as const).map((key) => (
            <label key={key} className="grid gap-1 capitalize">{key}
              <input className={field} value={entries[key]} onChange={(e) => setDraft({ ...entries, [key]: e.target.value })} />
            </label>
          ))}
          <button type="button" onClick={build} className="rounded border px-2 py-1">Build mapping</button>
          {error && <span role="alert" className="w-full">{error}</span>}
        </span>
      )}
    </span>
  );
}
