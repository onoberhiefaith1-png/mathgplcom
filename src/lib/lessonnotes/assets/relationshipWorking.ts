export function factorTreeWorking(source: string | undefined) {
  const input = (source ?? "").trim();
  if (!/^\d{1,9}$/.test(input) || Number(input) < 4) return null;
  const values: string[] = [];
  const parents: number[] = [];
  const split = (value: number, parent: number) => {
    const index = values.length;
    values.push(String(value));
    parents.push(parent);
    for (let divisor = Math.floor(Math.sqrt(value)); divisor >= 2; divisor--) {
      if (value % divisor) continue;
      split(divisor, index);
      split(value / divisor, index);
      break;
    }
  };
  split(Number(input), -1);
  return values.length > 1 ? { values, parents, givenCells: ["0:0"] } : null;
}

const list = (value: string) => value.split("|").map((item) => item.trim());
export function mappingWorking(source: string, range: string, outputs: string) {
  const domain = list(source);
  const targets = list(range);
  const values = list(outputs);
  const valid = (labels: string[]) => labels.length <= 12 && labels.every(Boolean) && new Set(labels).size === labels.length;
  if (!valid(domain) || !valid(targets) || values.length !== domain.length ||
    values.some((value) => !targets.includes(value))) return null;
  return { domain, targets, values };
}
