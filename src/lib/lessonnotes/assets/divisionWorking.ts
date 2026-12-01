import type { WorkingRow } from "./verticalWorking";

export interface DivisionWorking {
  radix: number;
  rows: WorkingRow[];
  givenCells: string[];
  divisorCoefficients?: string[];
}

const blank = (width: number) => Array<string>(width).fill("");
const plainDigits = (value: string, radix: number) =>
  /^[0-9A-Z]+$/.test(value) && [...value].every((symbol) => parseInt(symbol, 36) < radix);

const signedInteger = (value: string) => /^-?\d{1,5}$/.test(value);
const coefficientsOf = (value: string | undefined) =>
  (value ?? "").split("|").map((coefficient) => coefficient.trim().replace(/−/g, "-"));

function polynomialText(coefficients: bigint[]): string {
  return coefficients.flatMap((value, index) => {
    if (!value) return [];
    const power = coefficients.length - 1 - index;
    const magnitude = value < 0n ? -value : value;
    const monomial = power ? (magnitude === 1n ? "" : magnitude) + "x" + (power === 1 ? "" : "^" + power) : String(magnitude);
    return [(value < 0n ? " − " : " + ") + monomial];
  }).join("").trim().replace(/^\+\s*/, "");
}

function polynomialDivision(params: Record<string, string>): DivisionWorking | null {
  const dividend = coefficientsOf(params.dividend);
  const divisor = coefficientsOf(params.divisor);
  if (dividend.length < 2 || dividend.length > 12 || divisor.length < 2 || divisor.length > 12 ||
    [...dividend, ...divisor].some((value) => !signedInteger(value)) ||
    BigInt(dividend[0]) === 0n || BigInt(divisor[0]) === 0n) return null;
  const denominator = divisor.map(BigInt);
  const remaining = dividend.map(BigInt);
  const width = remaining.length;
  const quotient = blank(width);
  const work: WorkingRow[] = [];
  const terms = (values: bigint[]) => ["", ...values.map((value) => value === 0n ? "" : String(value))];
  for (let index = 0; index <= width - denominator.length; index++) {
    if (!remaining[index]) continue;
    if (remaining[index] % denominator[0] !== 0n) return null;
    const factor = remaining[index] / denominator[0];
    const product = Array<bigint>(width).fill(0n);
    quotient[index + denominator.length - 1] = String(factor);
    if (work.length) work.push({ role: "Bring down", rule: true, values: terms(remaining) });
    for (const [offset, coefficient] of denominator.entries()) {
      product[index + offset] = coefficient * factor;
      remaining[index + offset] -= product[index + offset];
    }
    work.push({ role: "Subtract", symbol: "−", values: terms(product) });
  }
  if (quotient.every((value) => !value)) quotient[width - 1] = "0";
  const remainder = terms(remaining);
  if (remaining.every((value) => !value)) remainder[width] = "0";
  return {
    radix: 10,
    divisorCoefficients: denominator.map(String),
    rows: [
      { role: "Quotient", values: ["", ...quotient] },
      { role: "Dividend", values: [polynomialText(denominator), ...dividend.map((value) => String(BigInt(value)))] },
      ...work,
      { role: "Remainder", rule: true, values: remainder },
    ],
    givenCells: Array.from({ length: width + 1 }, (_, index) => "1:" + index),
  };
}

export function divisionWorking(kind: string, params: Record<string, string>): DivisionWorking | null {
  if (kind === "polynomialLongDivision") return polynomialDivision(params);
  if (kind === "squareRootWorking") {
    const radicand = (params.radicand ?? "").trim();
    if (!/^\d{1,24}$/.test(radicand)) return null;
    const integer = String(BigInt(radicand));
    const pairs = integer.match(/^\d{1,2}(?=(?:\d\d)*$)|\d\d/g)!;
    const width = pairs.length;
    const terms = blank(width);
    const work: WorkingRow[] = [];
    let root = 0n;
    let remainder = 0n;
    const grouped = (value: bigint, end: number): string[] => {
      const digits = String(value).match(/^\d{1,2}(?=(?:\d\d)*$)|\d\d/g)!;
      return ["", ...blank(end + 1 - digits.length), ...digits, ...blank(width - end - 1)];
    };
    for (const [column, pair] of pairs.entries()) {
      const total = remainder * 100n + BigInt(pair);
      let digit = 9n;
      while ((20n * root + digit) * digit > total) digit--;
      const trial = 20n * root + digit;
      const product = trial * digit;
      if (column) {
        work.push({ role: "Bring down", rule: true, values: grouped(total, column) });
        work.push({ role: "Trial divisor", symbol: "Trial", values: grouped(trial, column) });
      }
      work.push({ role: "Subtract", symbol: "−", values: grouped(product, column) });
      terms[column] = String(digit);
      root = 10n * root + digit;
      remainder = total - product;
    }
    return {
      radix: 10,
      rows: [
        { role: "Root digits", values: ["", ...terms] },
        { role: "Radicand", values: ["", ...pairs] },
        ...work,
        { role: "Remainder", rule: true, values: grouped(remainder, width - 1) },
      ],
      givenCells: pairs.map((_, col) => "1:" + (col + 1)),
    };
  }

  if (kind === "syntheticDivision") {
    const root = (params.root ?? "").trim().replace(/−/g, "-");
    const coefficients = coefficientsOf(params.coefficients);
    if (!signedInteger(root) || coefficients.length < 2 || coefficients.length > 9 ||
      coefficients.some((value) => !signedInteger(value)) || BigInt(coefficients[0]) === 0n) return null;
    const multiplier = BigInt(root);
    let running = 0n;
    const products: string[] = ["", ""];
    const results: string[] = [""];
    for (const [index, coefficient] of coefficients.entries()) {
      const product = multiplier * running;
      if (index) products.push(String(product));
      running = BigInt(coefficient) + product;
      results.push(String(running));
    }
    return {
      radix: 10,
      rows: [
        { role: "Coefficients", values: [String(multiplier), ...coefficients.map((value) => String(BigInt(value)))] },
        { role: "Products", values: products },
        { role: "Quotient and remainder", rule: true, values: results },
      ],
      givenCells: Array.from({ length: coefficients.length + 1 }, (_, col) => "0:" + col),
    };
  }

  const short = kind === "shortDivision";
  const radix = short ? 10 : Number(params.base ?? "2");
  if (!Number.isInteger(radix) || radix < 2 || radix > 36) return null;
  const dividend = (params.dividend ?? "").trim().toUpperCase();
  const divisor = (params.divisor ?? "").trim().toUpperCase();
  if (dividend.length > 24 || divisor.length > 12 || !plainDigits(dividend, radix) || !plainDigits(divisor, radix)) return null;

  const base = BigInt(radix);
  const divisorValue = [...divisor].reduce((sum, value) => sum * base + BigInt(parseInt(value, 36)), 0n);
  if (!divisorValue || (short && divisorValue > 9n)) return null;
  const numeral = (value: bigint) => value.toString(radix).toUpperCase();
  const width = dividend.length;
  const quotient = blank(width);
  const carries = blank(width);
  const steps: WorkingRow[] = [];
  let remainder = 0n;
  let started = false;
  for (const [column, symbol] of [...dividend].entries()) {
    if (column && remainder !== 0n) carries[column] = numeral(remainder);
    const partial = remainder * base + BigInt(parseInt(symbol, 36));
    const q = partial / divisorValue;
    const product = q * divisorValue;
    remainder = partial - product;
    if (!started && !q && column !== width - 1) continue;
    const align = (value: bigint) => {
      const digits = numeral(value);
      return ["", ...blank(column + 1 - digits.length), ...digits, ...blank(width - column - 1)];
    };
    quotient[column] = numeral(q);
    if (!short) {
      if (started) steps.push({ role: "Bring down", rule: true, values: align(partial) });
      steps.push({ role: "Subtract", symbol: "−", values: align(product) });
    }
    started = true;
  }
  const remainderDigits = numeral(remainder);
  const dividendRow = short ? 2 : 1;
  return {
    radix,
    rows: [
      { role: "Quotient", values: ["", ...quotient] },
      ...(short ? [{ role: "Carried remainders", values: ["", ...carries] }] : []),
      { role: "Dividend", values: [numeral(divisorValue), ...dividend] },
      ...steps,
      { role: "Remainder", rule: !short, values: ["", ...blank(width - remainderDigits.length), ...remainderDigits] },
    ],
    givenCells: Array.from({ length: width + 1 }, (_, col) => dividendRow + ":" + col),
  };
}

export function defaultDivisionRows(kind: string): WorkingRow[] {
  const row = (role: string, rule = false): WorkingRow => ({ role, values: blank(4), rule });
  if (kind === "syntheticDivision") {
    return [row("Coefficients"), row("Products"), row("Quotient and remainder", true)];
  }
  if (kind === "squareRootWorking") return [row("Root digits"), row("Radicand"), row("Subtract"), row("Remainder", true)];
  return [
    row("Quotient"),
    ...(kind === "shortDivision" ? [row("Carried remainders")] : []),
    row("Dividend"),
    row("Remainder", kind !== "shortDivision"),
  ];
}
