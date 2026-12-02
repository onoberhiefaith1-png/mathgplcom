import { useState } from "react";
import { categoryKey, classificationWorking, setRegions } from "@/lib/lessonnotes/assets/classificationWorking";

interface Props {
  attrs: Record<string, unknown>;
  onChange: (patch: Record<string, unknown>) => void;
  selected?: boolean;
  board?: boolean;
}

const positions: Record<string, Array<[number,number]>> = {
  subset: [[46,47],[65,56],[80,85]],
  equal: [[50,49],[81,86]],
  disjoint: [[29,48],[71,48],[81,86]],
  overlap: [[28,48],[50,48],[72,48],[81,86]],
};
const valuesOf = (raw: unknown) => Array.isArray(raw) ? raw.map(String) : [];

export function ClassificationBuilder({ attrs, onChange, selected, board }: Props) {
  const kind = String(attrs.mathBuilder ?? "");
  const setDiagram = kind === "setRelationship";
  const mode = Object.hasOwn(positions, String(attrs.relation)) ? String(attrs.relation) : "overlap";
  const labels = valuesOf(attrs.labels);
  const stored = valuesOf(attrs.values);
  const values = labels.map((_, i) => stored[i] ?? "");
  const defaultGroups = setDiagram ? setRegions(mode) : ["Group 1","Group 2"];
  const groups = valuesOf(attrs.groups).length ? valuesOf(attrs.groups) : defaultGroups;
  const setNames = valuesOf(attrs.setNames);
  const [active, setActive] = useState<number | null>(null);
  const [draft, setDraft] = useState<Record<string,string>>({});
  const [error, setError] = useState("");
  const settings = selected && !board;
  const interact = board || settings;
  const params = { items: labels.join(" | "), placements: values.join(" | "), groups: groups.join(" | "),
    relation: mode, setA: setNames[0] || "A", setB: setNames[1] || "B", ...draft };
  const build = () => {
    const model = classificationWorking(kind,params);
    if (!model) {
      setError("Give every item a matching category. Use | between items and + to put one item in several categories.");
      return;
    }
    setDraft({});
    setActive(null);
    setError("");
    onChange(model);
  };
  const apply = (category: string) => {
    if (!interact || active === null) return;
    const before = values[active].split(" + ");
    const proposed = setDiagram
      ? category
      : before.includes(category) ? before.filter(v=>v!==category).join(" + ") : [...before.filter(Boolean),category].join(" + ");
    const value = categoryKey(proposed,groups) ?? "";
    onChange({ values: values.map((v,i)=>i===active?value:v) });
    if (setDiagram) setActive(null);
  };
  const groupSelector = (group: string, i: number) => {
    const members = labels.filter((_,j)=>values[j].split(" + ").includes(group));
    const pos = positions[mode][i];
    return <button key={group} type="button" disabled={!interact || active===null} onClick={()=>apply(group)}
      className={setDiagram ? "absolute max-w-[19%] -translate-x-1/2 -translate-y-1/2 rounded px-1 text-xs text-center" : "min-h-12 rounded border p-2 text-xs text-left"}
      style={setDiagram&&pos ? {left:pos[0]+"%",top:pos[1]+"%"} : undefined}>
      <span className="block font-semibold">{group}</span>
      <span className="block break-words">{members.join(", ") || "□"}</span>
    </button>;
  };
  return <span className="block w-full max-w-xl">
    {interact && <span className="flex flex-wrap gap-2 p-2 text-xs">
      <span className="w-full">Select an item, then choose {setDiagram ? "a region" : "its categories"}.</span>
      {labels.map((v,i)=><button key={v} type="button" data-sb-cell={i+":0"} aria-pressed={active===i}
        className={`rounded border px-2 py-1 ${active===i?"border-primary bg-primary/10":""}`}
        onFocus={()=>setActive(i)} onClick={()=>setActive(i)}>{v}</button>)}
    </span>}
    {setDiagram ? <span className="relative block aspect-[2/1]">
      <svg viewBox="0 0 400 200" className="h-full w-full" role="img" aria-label="Set relationship diagram">
        <rect x="8" y="8" width="384" height="184" rx="3" fill="none" stroke="currentColor" />
        {mode === "subset" ? <><circle cx="212" cy="94" r="76" fill="none" stroke="currentColor" />
          <circle cx="184" cy="94" r="43" fill="none" stroke="currentColor" /></> :
          mode === "equal" ? <circle cx="200" cy="94" r="76" fill="none" stroke="currentColor" /> :
          <><circle cx={mode==="disjoint"?117:150} cy="94" r="72" fill="none" stroke="currentColor" />
          <circle cx={mode==="disjoint"?283:250} cy="94" r="72" fill="none" stroke="currentColor" /></>}
        <text x="25" y="25" fill="currentColor" fontSize="12">A = {setNames[0] || "A"}</text>
        <text x="375" y="25" textAnchor="end" fill="currentColor" fontSize="12">B = {setNames[1] || "B"}</text>
      </svg>
      {groups.map(groupSelector)}
    </span> : <span className="grid grid-cols-2 gap-2 p-2">{groups.map(groupSelector)}</span>}
    {settings && <span className="grid gap-2 border-t p-2 text-xs">
      {setDiagram && <label className="grid gap-1">Relationship
        <select className="rounded border bg-background px-2 py-1" value={params.relation} onChange={e=>setDraft({...draft,relation:e.target.value})}>
          <option value="subset">A is a subset of B</option><option value="equal">Equal sets</option><option value="disjoint">Disjoint sets</option><option value="overlap">Overlapping sets</option>
        </select>
      </label>}
      {setDiagram && <p className="text-xs">Regions: {setRegions(params.relation).join(" · ")}</p>}
      {(setDiagram ? [["setA","Set A"],["setB","Set B"],["items","Items (use |)"],["placements","Region for each item (use |)"]] :
        [["groups","Category names (use |)"],["items","Items (use |)"],["placements","Category for each item (use |, and + for multiple categories)"]]).map(([k,label])=>
        <label key={k} className="grid gap-1">{label}
          <input className="rounded border bg-background px-2 py-1" value={params[k as keyof typeof params]}
            onChange={e=>setDraft({...draft,[k]:e.target.value})}/>
        </label>)}
      <button type="button" className="w-fit rounded border px-2 py-1" onClick={build}>Build activity</button>
      {error && <span className="text-destructive" role="alert">{error}</span>}
    </span>}
  </span>;
}
