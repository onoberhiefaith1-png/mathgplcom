import { useState } from "react";
import { SmartCell } from "../smarttable/SmartCell";
import { defaultWorking, verticalOperation, verticalRadix, verticalWorking, type WorkingRow } from "@/lib/lessonnotes/assets/verticalWorking";

interface Props {
  attrs: Record<string, unknown>;
  onChange: (patch: Record<string, unknown>) => void;
  selected?: boolean;
  board?: boolean;
}

const COLUMN = "inline-flex w-14 shrink-0 justify-center";
const BASES = Array.from({ length: 35 }, (_, i) => i + 2);
const DECIMAL_HEADINGS = ["Units", "Tens", "Hundreds"];

export function VerticalWorkingBuilder({ attrs, onChange, selected, board }: Props) {
  const kind = String(attrs.mathBuilder ?? "");
  const configuredRadix = verticalRadix(kind, attrs.radix);
  const radix = BASES.includes(configuredRadix) ? configuredRadix : verticalRadix(kind);
  const standardColumns = kind !== "decimalArithmetic";
  const showSubscripts = standardColumns && radix !== 10;
  const [firstDraft, setFirst] = useState<string | null>(null);
  const [secondDraft, setSecond] = useState<string | null>(null);
  const [baseDraft, setBase] = useState<number | null>(null);
  const [operation, setOperation] = useState(String(attrs.operation ?? "add"));
  const [error, setError] = useState("");
  const rows = Array.isArray(attrs.rows) && attrs.rows.length ? attrs.rows as WorkingRow[] :
    defaultWorking(verticalOperation(kind, operation) ?? "add");
  const width = rows[0].values.length;
  const fractionDigits = Number(attrs.fractionDigits || 0);
  const decimalAt = width - fractionDigits;
  const canAuthor = selected && !board;
  const numeralFromRow = (role: string) => {
    const values = rows.find((row) => row.role === role)?.values ?? [];
    const whole = values.slice(0, decimalAt).join("");
    const fraction = values.slice(decimalAt).join("");
    return fraction ? (whole || "0") + "." + fraction : whole;
  };
  const first = firstDraft ?? numeralFromRow("First number");
  const second = secondDraft ?? numeralFromRow("Second number");
  const displayBase = baseDraft ?? radix;

  const makeWorking = (base: number) => {
    const generated = verticalWorking(kind, { first, second, base: String(base), operation });
    if (!generated) {
      setError("Enter two valid numbers for base " + base + ". For subtraction, put the larger number first.");
      return;
    }
    setError("");
    setFirst(null);
    setSecond(null);
    setBase(null);
    onChange(generated);
  };
  const changeBase = (base: number) => {
    if (base === radix) {
      setBase(null);
      setError("");
      return;
    }
    if (!rows.some((row) => row.values.some(Boolean)) && !first && !second) {
      setBase(null);
      setError("");
      onChange({ radix: base });
      return;
    }
    setBase(base);
    makeWorking(base);
  };
  const editValue = (r: number, c: number, value: string) => onChange({
    rows: rows.map((row, i) => i === r ? { ...row, values: row.values.map((v, j) => j === c ? value : v) } : row),
  });
  const placeValues = standardColumns ? Array.from({ length: width }, (_, c) =>
    String(BigInt(radix) ** BigInt(width - 1 - c)),
  ) : [];

  return (
    <span className="block max-w-full overflow-x-auto text-foreground">
      <span className="inline-block font-mono tabular-nums">
        {standardColumns && (
          <span className="flex items-center border-b border-current/40 pb-1 font-sans text-xs font-semibold" aria-label={"Base " + radix + " place values"}>
            <span className="w-7 shrink-0" />
            {placeValues.map((value, c) => {
              const exponent = width - 1 - c;
              const name = radix === 10 ? DECIMAL_HEADINGS[exponent] : undefined;
              return <span key={c} className={COLUMN} data-place-value={value} title={value + "s"}>
                {name ?? (value.length > 5 ? <span>{radix}<sup>{exponent}</sup></span> : value + "s")}
              </span>;
            })}
          </span>
        )}
        {rows.map((row, r) => {
          const isWorking = row.role === "Carry" || row.role === "Regroup";
          return (
            <span key={r} className={`flex items-center ${row.rule ? "border-t border-current" : ""} ${isWorking ? "text-sm" : ""}`}>
              <span aria-hidden="true" className="inline-flex w-7 shrink-0 justify-center">{row.symbol}</span>
              {row.values.map((value, c) => (
                <span key={c} className="inline-flex items-center">
                  {c === decimalAt && <span className="w-2 text-center" aria-hidden="true">.</span>}
                  <span className={COLUMN + " items-baseline"}>
                    <SmartCell value={value} preserveText={showSubscripts} cellKey={`${r}:${c}`}
                      ariaLabel={`${row.role}, ${standardColumns ? placeValues[c] + "s" : "place " + (width - c)}`}
                      onChange={(next) => editValue(r, c, next)} />
                    {showSubscripts && isWorking && value && <sub aria-label={"base " + radix}>{radix}</sub>}
                  </span>
                </span>
              ))}
              {showSubscripts && <span className="inline-flex w-6 shrink-0 self-baseline">
                {!isWorking && <sub aria-label={"base " + radix}>{radix}</sub>}
              </span>}
            </span>
          );
        })}
      </span>
      {canAuthor && (
        <span className="mt-2 flex flex-wrap items-end gap-2 text-xs">
          <label className="grid gap-1">First number
            <input className="w-24 rounded border bg-background px-2 py-1" value={first} onChange={(e) => setFirst(e.target.value)} />
          </label>
          <label className="grid gap-1">Second number
            <input className="w-24 rounded border bg-background px-2 py-1" value={second} onChange={(e) => setSecond(e.target.value)} />
          </label>
          {standardColumns && <label className="grid gap-1">Base
            <select className="w-20 rounded border bg-background px-2 py-1" value={displayBase}
              onChange={(e) => changeBase(Number(e.target.value))}>
              {BASES.map((base) => <option key={base} value={base}>{base}</option>)}
            </select>
          </label>}
          {kind === "decimalArithmetic" && <label className="grid gap-1">Operation
            <select className="rounded border bg-background px-2 py-1" value={operation} onChange={(e) => setOperation(e.target.value)}>
              <option value="add">Addition</option><option value="subtract">Subtraction</option>
            </select>
          </label>}
          <button type="button" onClick={() => makeWorking(displayBase)} className="rounded border px-2 py-1">Build working</button>
          {error && <span role="alert" className="w-full">{error}</span>}
        </span>
      )}
    </span>
  );
}
