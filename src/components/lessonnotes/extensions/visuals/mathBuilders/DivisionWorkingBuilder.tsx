import { useState } from "react";
import { SmartCell } from "../smarttable/SmartCell";
import { MathInlineCanvas } from "../../MathInlineCanvas";
import { defaultDivisionRows, divisionWorking, polynomialText } from "@/lib/lessonnotes/assets/divisionWorking";
import type { WorkingRow } from "@/lib/lessonnotes/assets/verticalWorking";
import { latexToTree, treeToLatex } from "@/lib/smartboard/mathTreeLatex";
import type { Row } from "@/lib/smartboard/mathTree";
import { renderMathInline } from "@/lib/notebook/mathRender";

interface Props {
  attrs: Record<string, unknown>;
  onChange: (patch: Record<string, unknown>) => void;
  selected?: boolean;
  board?: boolean;
}

const field = "w-24 rounded border bg-background px-2 py-1";

function PolynomialField({ label, value, onChange }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const [draft, setDraft] = useState<Row | null>(null);
  return (
    <span className="grid min-w-40 gap-1">
      {label}
      <span className="block min-h-8 rounded border bg-background px-2 py-1 text-sm">
        {draft ? (
          <MathInlineCanvas root={draft} onChange={(row) => { setDraft(row); onChange(treeToLatex(row)); }}
            onBlur={() => setDraft(null)} focused onFocus={() => {}} ariaLabel={label} />
        ) : (
          <button type="button" className="block min-h-5 w-full cursor-text text-left" aria-label={"Edit " + label.toLowerCase()}
            onClick={() => setDraft(latexToTree(value))}>
            {value ? renderMathInline(value, label, { nowrap: true }) : <span className="text-muted-foreground">Enter {label.toLowerCase()}</span>}
          </button>
        )}
      </span>
    </span>
  );
}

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
  const divisorColumns = Number(attrs.divisorColumns) || 1;
  const expressionLayout = polynomial && typeof attrs.divisorExpression === "string";
  const left = leftDraft ?? (polynomial ? String(attrs.divisorExpression ?? givens[0] ?? "") : givens[0] ?? "");
  const legacyCoefficients = givens.slice(1);
  const legacyDividend = legacyCoefficients.length && legacyCoefficients.every((value) => /^-?\d+$/.test(value))
    ? polynomialText(legacyCoefficients.map(BigInt)) : "";
  const right = rightDraft ?? (polynomial ? String(attrs.dividendExpression ?? legacyDividend) : givens.slice(1).join(synthetic ? " | " : ""));
  const base = baseDraft ?? String(radix);
  const makeWorking = () => {
    const solved = divisionWorking(kind, { divisor: left, dividend: right, root: left, coefficients: right, base, radicand: right });
    if (!solved) {
      setError(polynomial ? "Use one variable and whole-number powers from 0 to 11, for example 2s³ − 3s² + 4s − 7. Enter a nonzero divisor of equal or lower degree." : radical ? "Enter a nonnegative whole number." : synthetic ? "Enter an integer root and a list of integer coefficients separated by |. Include zeros for missing powers."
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
      displayValue={polynomial ? renderMathInline(value, r + ":" + c, { nowrap: true }) : undefined}
      ariaLabel={label} onChange={(next) => patchCell(r, c, next)} />
  );
  const columnWidth = expressionLayout ? undefined : synthetic || polynomial ? Math.max(4, ...rows.flatMap((row) => row.values.slice(1).map((value) => value.length + 2))) + "ch" : "2.25rem";
  const arithmeticColumns = rows[0].values.length - divisorColumns;
  const visibleCell = (r: number, c: number) => c > 0 ||
    rows[r].role === (synthetic ? "Coefficients" : "Dividend");

  return (
    <span className="block max-w-full overflow-x-auto">
      {showBase && <span className="block text-xs text-muted-foreground">Base {radix}</span>}
      <span className="inline-grid grid-cols-[max-content_auto] font-mono tabular-nums" data-division-layout={kind}>
        {polynomial && !expressionLayout && <>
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
              <span className="flex min-w-16 items-center justify-end pr-2 whitespace-nowrap">
                {dividend && expressionLayout ? row.values.slice(0, divisorColumns).map((value, c) => (
                  <span key={c}>{cell(r, c, value, "Divisor, term " + (c + 1))}</span>
                )) : visibleCell(r, 0) ? cell(r, 0, row.values[0], synthetic ? "Synthetic divisor root" : "Divisor") : radicand ? "√" : showLabel ? "R" : row.symbol}
                {subscript && dividend && <sub>{radix}</sub>}
              </span>
              <span className={`${expressionLayout ? "grid" : "flex"} items-stretch ${dividend || synthetic ? "border-l border-current" : ""} ${dividend || radicand || row.rule ? "border-t border-current" : ""} ${carries ? "text-xs" : ""}`}
                style={expressionLayout ? { gridTemplateColumns: `repeat(${arithmeticColumns}, minmax(3.5ch, 1fr))` } : undefined}>
                {row.values.slice(divisorColumns).map((value, index) => (
                  <span key={index} className="inline-flex shrink-0 items-center justify-center whitespace-nowrap" style={{ width: columnWidth }}>
                    {cell(r, index + divisorColumns, value, row.role + ", column " + (index + 1))}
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
          {polynomial ? <>
            <PolynomialField label="Divisor" value={left} onChange={setLeft} />
            <PolynomialField label="Dividend" value={right} onChange={setRight} />
            <span className="basis-full text-muted-foreground"># for powers · ## for subscripts · → to exit</span>
          </> : <>
          {!radical && <label className="grid gap-1">{synthetic ? "Root of divisor" : "Divisor"}
            <input className={field} value={left} onChange={(e) => setLeft(e.target.value)} />
          </label>}
          <label className="grid gap-1">{radical ? "Radicand" : synthetic ? "Coefficients (highest power first)" : "Dividend"}
            <input className={field + (synthetic ? " min-w-48" : "")} value={right} onChange={(e) => setRight(e.target.value)}
              placeholder={synthetic ? "1 | 0 | −5 | 6" : undefined} />
          </label>
          </>}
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
