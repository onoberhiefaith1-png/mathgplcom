import type { WorkingRow } from "./verticalWorking";

export interface DivisionWorking {
  radix: number;
  rows: WorkingRow[];
  givenCells: string[];
  divisorCoefficients?: string[];
  divisorColumns?: number;
  divisorExpression?: string;
  dividendExpression?: string;
}

const blank = (width: number) => Array<string>(width).fill("");
const plainDigits = (value: string, radix: number) =>
  /^[0-9A-Z]+$/.test(value) && [...value].every((symbol) => parseInt(symbol, 36) < radix);

const signedInteger = (value: string) => /^-?\d{1,5}$/.test(value);
const coefficientsOf = (value: string | undefined) =>
  (value ?? "").split("|").map((coefficient) => coefficient.trim().replace(/−/g, "-"));

export function polynomialText(coefficients: bigint[]): string {
  return coefficients.flatMap((value, index) => {
    if (!value) return [];
    const power = coefficients.length - 1 - index;
    const magnitude = value < 0n ? -value : value;
    const monomial = power ? (magnitude === 1n ? "" : magnitude) + "x" + (power === 1 ? "" : "^" + power) : String(magnitude);
    return [(value < 0n ? " − " : " + ") + monomial];
  }).join("").trim().replace(/^\+\s*/, "");
}

function polynomialDivision(params: Record<string, string>): DivisionWorking | null {
  if (!params.dividend?.includes("|") || !params.divisor?.includes("|")) {
    return polynomialExpressionWorking(params);
  }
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

function parsePolynomial(source = "") {
  const text = source.replace(/−/g, "-").replace(/\s+/g, "")
    .replace(/([_^])\{(\d+)\}/g, "$1$2")
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, (power) => "^" + [...power].map((d) => "⁰¹²³⁴⁵⁶⁷⁸⁹".indexOf(d)).join(""));
  const terms = text.match(/[+-]?[^+-]+/g) ?? [];
  if (!terms.length || terms.join("") !== text) return null;
  const coefficients = Array<bigint>(12).fill(0n);
  let variable = "";
  for (const term of terms) {
    const match = /^([+-]?)(\d{0,5})([a-z](?:_\d{1,3})?)?(?:\^(\d{1,2}))?$/i.exec(term);
    if (!match || (!match[2] && !match[3]) || (!match[3] && match[4])) return null;
    const [, sign, digits, name, exponent] = match;
    const power = name ? Number(exponent ?? 1) : 0;
    if (power >= coefficients.length || (name && variable && name !== variable)) return null;
    if (name) variable = name;
    coefficients[power] += (sign === "-" ? -1n : 1n) * BigInt(digits || "1");
  }
  let degree = coefficients.length - 1;
  while (degree > 0 && !coefficients[degree]) degree--;
  return { coefficients: coefficients.slice(0, Math.max(1, degree + 1)).reverse(), variable };
}

const abs = (value: bigint) => value < 0n ? -value : value;
const gcd = (a: bigint, b: bigint): bigint => b === 0n ? abs(a) : gcd(b, a % b);

function expressionTerm(value: bigint, scale: bigint, power: number, variable: string, leading: boolean) {
  const common = gcd(value, scale);
  const a = abs(value) / common;
  const b = scale / common;
  const sign = value < 0n ? "-" : leading ? "" : "+";
  const coefficient = b !== 1n ? `\\frac{${a}}{${b}}` : power && a === 1n ? "" : String(a);
  return sign + coefficient + (power ? variable + (power > 1 ? "^{" + power + "}" : "") : "");
}

function polynomialExpressionWorking(params: Record<string, string>): DivisionWorking | null {
  const top = parsePolynomial(params.dividend);
  const bottom = parsePolynomial(params.divisor);
  if (!top || !bottom || !bottom.coefficients[0] || top.coefficients.length < bottom.coefficients.length ||
    (top.variable && bottom.variable && top.variable !== bottom.variable)) return null;
  const variable = (top.variable || bottom.variable || "x").replace(/_(\d+)/, "_{$1}");
  const denominator = bottom.coefficients;
  const remaining = [...top.coefficients];
  const width = remaining.length;
  const quotient = blank(width);
  const work: WorkingRow[] = [];
  const terms = (values: bigint[], scale = 1n) => {
    let leading = true;
    return values.map((value, index) => {
      if (!value) return "";
      const term = expressionTerm(value, scale, values.length - 1 - index, variable, leading);
      leading = false;
      return term;
    });
  };
  const divisor = terms(denominator).filter(Boolean);
  const dividend = terms(remaining);
  let scale = 1n;
  let first = true;
  for (let index = 0; index <= width - denominator.length; index++) {
    if (!remaining[index]) continue;
    if (work.length) work.push({ role: "Bring down", rule: true, values: [...blank(divisor.length), ...terms(remaining, scale)] });
    const lead = denominator[0];
    const multiplier = abs(lead) / gcd(remaining[index], lead);
    const factor = remaining[index] * multiplier / lead;
    scale *= multiplier;
    quotient[index] = expressionTerm(factor, scale, width - denominator.length - index, variable, first);
    first = false;
    for (let c = 0; c < remaining.length; c++) remaining[c] *= multiplier;
    const product = Array<bigint>(width).fill(0n);
    for (const [offset, coefficient] of denominator.entries()) {
      product[index + offset] = coefficient * factor;
      remaining[index + offset] -= product[index + offset];
    }
    work.push({ role: "Subtract", symbol: "−", values: [...blank(divisor.length), ...terms(product, scale)] });
  }
  if (first) quotient[width - 1] = "0";
  if (!dividend.some(Boolean)) dividend[width - 1] = "0";
  const remainder = terms(remaining, scale);
  if (!remainder.some(Boolean)) remainder[width - 1] = "0";
  return {
    radix: 10,
    divisorColumns: divisor.length,
    divisorExpression: divisor.join(""),
    dividendExpression: dividend.join(""),
    rows: [
      { role: "Quotient", values: [...blank(divisor.length), ...quotient] },
      { role: "Dividend", values: [...divisor, ...dividend] },
      ...work,
      { role: "Remainder", rule: work.length > 0, values: [...blank(divisor.length), ...remainder] },
    ],
    givenCells: [],
  };
}

/** Shared digit working for the lesson-note editor and the AI builder. */
export function longDivisionLayout(dividend: string, divisor: string) {
  if (!/^\d{1,24}$/.test(dividend) || !/^\d{1,15}$/.test(divisor)) return null;
  const value = BigInt(divisor);
  if (!value) return null;
  const working = divisionWorking("longDivision", { dividend, divisor, base: "10" });
  if (!working) return null;
  const padding = blank(Math.max(0, 3 - dividend.length));
  const [quotient, , ...steps] = working.rows;
  return {
    divisor: String(value),
    dividendDigits: [...padding, ...dividend],
    quotientDigits: [...padding, ...quotient.values.slice(1)],
    workingRows: steps.map((row) => [...padding, ...row.values.slice(1)]),
    showWorking: true,
  };
}

export function isLongDivisionActivity(structureId?: string | null, attrs?: Record<string, unknown> | null) {
  return structureId === "longdivision" || attrs?.mathBuilder === "polynomialLongDivision";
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
