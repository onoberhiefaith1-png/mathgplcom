import { useState } from "react";
import { SmartCell } from "../smarttable/SmartCell";
import { defaultDivisionRows, divisionWorking } from "@/lib/lessonnotes/assets/divisionWorking";
import type { WorkingRow } from "@/lib/lessonnotes/assets/verticalWorking";

interface Props {
  attrs: Record<string, unknown>;
  onChange: (patch: Record<string, unknown>) => void;
  selected?: boolean;
  board?: boolean;
}

const field = "w-24 rounded border bg-background px-2 py-1";

export function DivisionWorkingBuilder({ attrs, onChange, selected, board }: Props) {
  const kind = String(attrs.mathBuilder ?? "");
  const synthetic = kind === "syntheticDivision";
  const polynomial = kind === "polynomialLongDivision";
  const radical = kind === "squareRootWorking";
  const rows = Array.isArray(attrs.rows) && attrs.rows.length ? attrs.rows as WorkingRow[] : defaultDivisionRows(kind);
  const givens = rows.find((row) => row.role === (synthetic ? "Coefficients" : radical ? "Radicand" : "Dividend"))?.values ?? [];
  const [leftDraft, setLeft] = useState<string | null>(null);
  const [rightDraft, setRight] = useState<string | null>(null);
  const [baseDraft, setBase] = useState<string | null>(null);
  const [error, setError] = useState("");
  const radix = Number(attrs.radix ?? (kind === "baseDivision" ? 2 : 10));
  const showBase = radix !== 10 && !synthetic;
  const left = leftDraft ?? (polynomial && Array.isArray(attrs.divisorCoefficients) ? attrs.divisorCoefficients.join(" | ") : givens[0] ?? "");
  const right = rightDraft ?? givens.slice(1).join(synthetic || polynomial ? " | " : "");
  const base = baseDraft ?? String(radix);
  const makeWorking = () => {
    const solved = divisionWorking(kind, { divisor: left, dividend: right, root: left, coefficients: right, base, radicand: right });
    if (!solved) {
      setError(polynomial ? "Enter both coefficient lists in descending powers, including zeros. Each quotient coefficient must be an integer." : radical ? "Enter a nonnegative whole number." : synthetic ? "Enter an integer root and a list of integer coefficients separated by |. Include zeros for missing powers."
        : kind === "shortDivision" ? "Enter a whole-number dividend and a nonzero, one-digit divisor."
        : "Check that both numbers use digits in the selected base and the divisor is above zero.");
      return;
    }
    setError("");
    setLeft(null);
    setRight(null);
    setBase(null);
    onChange({ ...solved });
  };
  const patchCell = (r: number, c: number, value: string) => onChange({
    rows: rows.map((row, i) => i === r ? { ...row, values: row.values.map((v, j) => j === c ? value : v) } : row),
  });
  const cell = (r: number, c: number, value: string, label: string) => (
    <SmartCell cellKey={r + ":" + c} value={value} preserveText={showBase || synthetic || polynomial}
      ariaLabel={label} onChange={(next) => patchCell(r, c, next)} />
  );
  const columnWidth = synthetic || polynomial ? Math.max(4, ...rows.flatMap((row) => row.values.slice(1).map((value) => value.length + 2))) + "ch" : "2.25rem";
  const visibleCell = (r: number, c: number) => c > 0 ||
    rows[r].role === (synthetic ? "Coefficients" : "Dividend");

  return (
    <span className="block max-w-full overflow-x-auto">
      {showBase && <span className="block text-xs text-muted-foreground">Base {radix}</span>}
      <span className="inline-grid grid-cols-[max-content_auto] font-mono tabular-nums" data-division-layout={kind}>
        {polynomial && <>
          <span />
          <span className="flex pb-1 text-[11px]" aria-label="Polynomial powers">
            {rows[0].values.slice(1).map((_, index, columns) => {
              const power = columns.length - index - 1;
              return <span className="inline-block text-center" style={{ width: columnWidth }} key={index}>
                {power > 0 ? <>x{power > 1 && <sup>{power}</sup>}</> : "1"}
              </span>;
            })}
          </span>
        </>}
        {rows.map((row, r) => {
          const dividend = row.role === "Dividend";
          const radicand = row.role === "Radicand";
          const remainder = row.role === "Remainder";
          const showLabel = remainder && kind === "shortDivision";
          const carries = row.role === "Carried remainders";
          const subscript = showBase && !carries;
          return (
            <span key={r} className="contents">
              <span className="flex min-w-16 items-center justify-end pr-2">
                {visibleCell(r, 0) ? cell(r, 0, row.values[0], synthetic ? "Synthetic divisor root" : "Divisor") : radicand ? "√" : showLabel ? "R" : row.symbol}
                {subscript && dividend && <sub>{radix}</sub>}
              </span>
              <span className={`flex items-stretch ${dividend || synthetic ? "border-l border-current" : ""} ${dividend || radicand || row.rule ? "border-t border-current" : ""} ${carries ? "text-xs" : ""}`}>
                {row.values.slice(1).map((value, index) => (
                  <span key={index} className="inline-flex shrink-0 items-center justify-center" style={{ width: columnWidth }}>
                    {cell(r, index + 1, value, row.role + ", column " + (index + 1))}
                  </span>
                ))}
              </span>
              {subscript && <span className="w-5 self-baseline"><sub>{radix}</sub></span>}
            </span>
          );
        })}
      </span>
      {selected && !board && (
        <span className="mt-2 flex flex-wrap items-end gap-2 text-xs">
          {!radical && <label className="grid gap-1">{polynomial ? "Divisor coefficients" : synthetic ? "Root of divisor" : "Divisor"}
            <input className={field} value={left} onChange={(e) => setLeft(e.target.value)} />
          </label>}
          <label className="grid gap-1">{radical ? "Radicand" : polynomial ? "Dividend coefficients" : synthetic ? "Coefficients (highest power first)" : "Dividend"}
            <input className={field + (synthetic || polynomial ? " min-w-48" : "")} value={right} onChange={(e) => setRight(e.target.value)}
              placeholder={synthetic ? "1 | 0 | −5 | 6" : undefined} />
          </label>
          {kind === "baseDivision" && <label className="grid gap-1">Base
            <input type="number" min="2" max="36" className={field} value={base} onChange={(e) => setBase(e.target.value)} />
          </label>}
          <button type="button" onClick={makeWorking} className="rounded border px-2 py-1">Build working</button>
          {error && <span role="alert" className="w-full">{error}</span>}
        </span>
      )}
    </span>
  );
}
