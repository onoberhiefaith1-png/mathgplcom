type Operation = "add" | "subtract" | "multiply";

export interface WorkingRow {
  role: string;
  symbol?: string;
  rule?: boolean;
  values: string[];
}

const blank = (width: number): string[] => Array<string>(width).fill("");
const rightAlign = (digits: string, width: number): string[] => [...blank(width - digits.length), ...digits];
const digit = (number: number) => number.toString(36).toUpperCase();

export const verticalOperation = (id: string, requested?: string): Operation | null => {
  if (id === "decimalArithmetic") return requested === "subtract" ? "subtract" : requested === "add" ? "add" : null;
  if (/Addition$/.test(id)) return "add";
  if (/Subtraction$/.test(id)) return "subtract";
  if (/Multiplication$/.test(id)) return "multiply";
  return null;
};

export const verticalRadix = (id: string, requested?: unknown): number =>
  id === "decimalArithmetic" ? 10 : Number(requested ?? (id.startsWith("base") ? 2 : 10));

export const verticalSymbol = (op: Operation) => op === "add" ? "+" : op === "subtract" ? "−" : "×";

export function defaultWorking(op: Operation, width = 4): WorkingRow[] {
  const row = (role: string, symbol?: string, rule?: boolean) => ({ role, symbol, rule, values: blank(width) });
  return [
    ...(op !== "multiply" ? [row(op === "add" ? "Carry" : "Regroup")] : []),
    row("First number"),
    row("Second number", verticalSymbol(op)),
    ...(op === "multiply" ? [row("First partial product", undefined, true), row("Second partial product", "+")] : []),
    row("Result", undefined, true),
  ];
}

export function verticalWorking(id: string, params: Record<string, string>) {
  const op = verticalOperation(id, params.operation ?? "add");
  const isDecimal = id === "decimalArithmetic";
  const radix = verticalRadix(id, params.base);
  if (!op || !Number.isInteger(radix) || radix < 2 || radix > 36) return null;
  const first = (params.first ?? "").trim().toUpperCase();
  const second = (params.second ?? "").trim().toUpperCase();
  const pattern = isDecimal ? /^\d+(?:\.\d+)?$/ : /^[0-9A-Z]+$/;
  if (![first, second].every((value) => value.length <= 18 && pattern.test(value))) return null;
  const [leftWhole, leftFraction = ""] = first.split(".");
  const [rightWhole, rightFraction = ""] = second.split(".");
  const fractionDigits = Math.max(leftFraction.length, rightFraction.length);
  const left = leftWhole + leftFraction.padEnd(fractionDigits, "0");
  const right = rightWhole + rightFraction.padEnd(fractionDigits, "0");
  const toDigits = (source: string) => [...source].map((symbol) => parseInt(symbol, 36));
  const a = toDigits(left);
  const b = toDigits(right);
  if ([...a, ...b].some((value) => value >= radix)) return null;
  const base = BigInt(radix);
  const exact = (values: number[]) => values.reduce((sum, value) => sum * base + BigInt(value), 0n);
  const x = exact(a);
  const y = exact(b);
  if (op === "subtract" && x < y) return null;
  const answer = (op === "multiply" ? x * y : op === "subtract" ? x - y : x + y)
    .toString(radix).toUpperCase().padStart(fractionDigits + 1, "0");
  const width = Math.max(left.length, right.length, answer.length);
  const firstRow = rightAlign(left, width);
  const secondRow = rightAlign(right, width);
  const givenRows = [
    { role: "First number", values: firstRow },
    { role: "Second number", symbol: verticalSymbol(op), values: secondRow },
  ];
  const resultRow = { role: "Result", rule: true, values: rightAlign(answer, width) };
  let rows: WorkingRow[];
  let firstGiven = 0;

  if (op === "multiply") {
    const products = b.length > 1 ? [...b].reverse().map((value, index) => {
      // A zero partial product still occupies its own place-value row.
      const product = (x * BigInt(value)).toString(radix).toUpperCase();
      return {
        role: "Partial product " + (index + 1),
        symbol: index === b.length - 1 ? "+" : undefined,
        rule: index === 0,
        values: [...rightAlign(product, width - index), ...blank(index)],
      };
    }) : [];
    rows = [...givenRows, ...products, resultRow];
  } else {
    const work = blank(width);
    const top = firstRow.map((value) => value ? parseInt(value, 36) : 0);
    const bottom = secondRow.map((value) => value ? parseInt(value, 36) : 0);
    if (op === "add") {
      let carry = 0;
      for (let c = width - 1; c > 0; c--) {
        carry = Math.floor((top[c] + bottom[c] + carry) / radix);
        if (carry) work[c - 1] = digit(carry);
      }
    } else {
      for (let c = width - 1; c > 0; c--) {
        if (top[c] >= bottom[c]) continue;
        let source = c - 1;
        while (source > 0 && top[source] === 0) source--;
        top[source]--;
        for (let next = source + 1; next < c; next++) top[next] = radix - 1;
        top[c] += radix;
        for (let next = source; next <= c; next++) work[next] = top[next].toString(radix).toUpperCase();
      }
    }
    rows = [{ role: op === "add" ? "Carry" : "Regroup", values: work }, ...givenRows, resultRow];
    firstGiven = 1;
  }
  const givenCells = [firstRow, secondRow].flatMap((values, r) =>
    values.flatMap((value, c) => value ? [(firstGiven + r) + ":" + c] : []));
  return { operation: op, radix, fractionDigits, rows, givenCells };
}


/** Number-base addition (the `#` Math Builder), including vertical addition
 *  that has been switched to a radix other than ten. */
export function isNumberBaseAddition(attrs?: Record<string, unknown> | null): boolean {
  if (!attrs) return false;
  const kind = String(attrs.mathBuilder ?? "");
  if (kind === "baseAddition") return true;
  if (kind !== "verticalAddition") return false;
  return verticalRadix(kind, attrs.radix ?? attrs.base) !== 10;
}
