import { readNumber } from "./statsWorking";

const list = (value: string | undefined) => (value ?? "").split("|").map(s=>s.trim());
const unique = (a: string[]) => a.every(Boolean) && new Set(a).size === a.length;
export const setRegions = (mode: string) => mode === "subset" ? ["A", "B only", "Outside"] :
  mode === "equal" ? ["Both sets", "Outside"] : mode === "disjoint" ? ["A only","B only","Outside"] :
  ["A only","Both sets","B only","Outside"];

export function categoryKey(raw: string, groups: string[]): string | null {
  const choices = raw.split("+").map(v=>v.trim());
  if (!unique(choices) || choices.some(v=>!groups.includes(v))) return null;
  return groups.filter(v=>choices.includes(v)).join(" + ");
}

export function classificationWorking(kind: string, params: Record<string,string>) {
  const mode = (params.relation ?? "overlap").toLowerCase();
  const items = list(params.items);
  const placements = list(params.placements);
  const isSet = kind === "setRelationship";
  if (isSet && !["subset","equal","disjoint","overlap"].includes(mode)) return null;
  const groups = isSet ? setRegions(mode) : list(params.groups);
  if (!unique(groups) || groups.length < 2 || groups.length > 6 || groups.some(label=>label.includes("+")) ||
    !unique(items) || items.length > 20 || placements.length !== items.length) return null;
  const keyed = placements.map(s=>categoryKey(s,groups));
  if (keyed.some((v,i)=>!v || (isSet && placements[i].includes("+")))) return null;
  return { labels: items, values: keyed as string[], groups, relation: mode, setNames: [params.setA?.trim() || "A",params.setB?.trim() || "B"] };
}

export function branchingWorking(params: Record<string,string>) {
  const start = readNumber(params.start);
  const rules = list(params.branches);
  if (!Number.isFinite(start) || rules.length < 1 || rules.length > 18) return null;
  const parents = [-1], values = [String(start)], edges = [""];
  for (let i=0;i<rules.length;i++) {
    const parsed = /^(\d+)\s*:\s*([+−*×/÷-])\s*(\S+)$/.exec(rules[i]);
    if (!parsed) return null;
    const parent = Number(parsed[1])-1;
    const op = parsed[2];
    const factor = readNumber(parsed[3]);
    if (parent < 0 || parent >= values.length || !Number.isFinite(factor)) return null;
    const current = Number(values[parent]);
    const value = op === "+" ? current+factor : op === "-" || op === "−" ? current-factor :
      op === "×" || op === "*" ? current*factor : current/factor;
    if (!Number.isFinite(value) || Math.abs(value)>1e6) return null;
    parents.push(parent);
    values.push(String(Number(value.toPrecision(12))));
    edges.push((op==="*" ? "×" : op==="/" ? "÷" : op==="-" ? "−" : op)+" "+factor);
  }
  return { parents, values, edges, givenCells:["0:0"], branches: rules.join(" | ") };
}
