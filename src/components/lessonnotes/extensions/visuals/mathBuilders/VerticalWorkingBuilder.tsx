import { useState } from "react";
import { SmartCell } from "../smarttable/SmartCell";
import { defaultWorking, verticalOperation, verticalWorking, type WorkingRow } from "@/lib/lessonnotes/assets/verticalWorking";

interface Props {
  attrs: Record<string, unknown>;
  onChange: (patch: Record<string, unknown>) => void;
  selected?: boolean;
  board?: boolean;
}

export function VerticalWorkingBuilder({ attrs, onChange, selected, board }: Props) {
  const kind = String(attrs.mathBuilder ?? "");
  const [first, setFirst] = useState("");
  const [second, setSecond] = useState("");
  const [base, setBase] = useState(String(attrs.radix ?? "2"));
  const [operation, setOperation] = useState(String(attrs.operation ?? "add"));
  const [error, setError] = useState("");
  const rows = Array.isArray(attrs.rows) && attrs.rows.length ? attrs.rows as WorkingRow[] :
    defaultWorking(verticalOperation(kind, operation) ?? "add");
  const width = rows[0].values.length;
  const radix = Number(attrs.radix);
  const decimalAt = width - Number(attrs.fractionDigits || 0);
  const canAuthor = selected && !board;
  const isBase = kind.startsWith("base");
  const makeWorking = () => {
    const generated = verticalWorking(kind, { first, second, base, operation });
    if (!generated) {
      setError("Check the numbers and base. For subtraction, put the larger number first.");
      return;
    }
    setError("");
    onChange(generated);
  };
  const editValue = (r: number, c: number, value: string) => onChange({
    rows: rows.map((row, i) => i === r ? { ...row, values: row.values.map((v, j) => j === c ? value : v) } : row),
  });

  return (
    <span className="block max-w-full overflow-x-auto text-foreground">
      {isBase && Number.isInteger(radix) && <span className="block text-sm">Base {radix}</span>}
      <span className="inline-block font-mono tabular-nums">
        {rows.map((row, r) => (
          <span key={r} className={`flex items-center ${row.rule ? "border-t border-current" : ""} ${r === 0 && (row.role === "Carry" || row.role === "Regroup") ? "text-sm" : ""}`}>
            <span aria-hidden="true" className="inline-flex w-7 justify-center">{row.symbol}</span>
            {row.values.map((value, c) => (
              <span key={c} className="inline-flex items-center">
                {c === decimalAt && <span className="w-2 text-center" aria-hidden="true">.</span>}
                <span className="inline-flex w-9 shrink-0 justify-center">
                  <SmartCell value={value} preserveText={isBase} cellKey={`${r}:${c}`} ariaLabel={`${row.role}, place ${width - c}`}
                    onChange={(next) => editValue(r, c, next)} />
                </span>
              </span>
            ))}
          </span>
        ))}
      </span>
      {canAuthor && (
        <span className="mt-2 flex flex-wrap items-end gap-2 text-xs">
          <label className="grid gap-1">First number
            <input className="w-24 rounded border bg-background px-2 py-1" value={first} onChange={(e) => setFirst(e.target.value)} />
          </label>
          <label className="grid gap-1">Second number
            <input className="w-24 rounded border bg-background px-2 py-1" value={second} onChange={(e) => setSecond(e.target.value)} />
          </label>
          {isBase && <label className="grid gap-1">Base
            <input type="number" min="2" max="36" className="w-16 rounded border bg-background px-2 py-1"
              value={base} onChange={(e) => setBase(e.target.value)} />
          </label>}
          {kind === "decimalArithmetic" && <label className="grid gap-1">Operation
            <select className="rounded border bg-background px-2 py-1" value={operation} onChange={(e) => setOperation(e.target.value)}>
              <option value="add">Addition</option><option value="subtract">Subtraction</option>
            </select>
          </label>}
          <button type="button" onClick={makeWorking} className="rounded border px-2 py-1">Build working</button>
          {error && <span role="alert" className="w-full">{error}</span>}
        </span>
      )}
    </span>
  );
}
