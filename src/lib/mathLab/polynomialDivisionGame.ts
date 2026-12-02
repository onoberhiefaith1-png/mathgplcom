import { generateTableLines, gridFromObject } from "@/lib/floating/tableGrid";
import { divisionWorking } from "@/lib/lessonnotes/assets/divisionWorking";
import { rearrangeStream } from "@/lib/lessonnotes/floatingCompile";
import { isCellCorrect, type TableEntries, type TableGroup } from "@/lib/smartboard/tableActivity";

export const POLYNOMIAL_GAME_TITLE = "Polynomial Long Division";
const OBJECT_ID = "math-lab-polynomial-long-division";

export const POLYNOMIAL_LIMITS = {
  dividend: { power: 4, coefficient: 9 },
  divisor: { power: 2, coefficient: 5 },
} as const;
export type Operand = keyof typeof POLYNOMIAL_LIMITS;
export type Coefficients = ReadonlyArray<number | null>;
export type PolynomialOperands = Readonly<Record<Operand, Coefficients>>;
export type PolynomialVariable = "s" | "x" | "t";
export const INITIAL_POLYNOMIAL_OPERANDS: PolynomialOperands = {
  dividend: [-7, 4, -3, 2, null],
  divisor: [-2, 1, null],
};

function validOperand(side: Operand, values: Coefficients) {
  const { power, coefficient } = POLYNOMIAL_LIMITS[side];
  return values.length === power + 1 &&
    Array.from(values).every((value) => value === null || Number.isInteger(value) && Math.abs(value) <= coefficient) &&
    (side !== "divisor" || values.some((value) => value != null && value !== 0));
}

export function editPolynomialTerm(operands: PolynomialOperands, side: Operand, power: number, value: number | null) {
  if (!Number.isInteger(power) || power < 0 || power > POLYNOMIAL_LIMITS[side].power || value === operands[side][power]) return operands;
  const values = operands[side].map((old, index) => index === power ? value : old);
  return validOperand(side, values) ? { ...operands, [side]: values } : operands;
}

function powerPart(variable: PolynomialVariable, power: number) {
  return power === 0 ? "" : power === 1 ? variable : variable + "^{" + power + "}";
}

export function polynomialTerm(value: number, power: number, variable: PolynomialVariable, signed = false) {
  const suffix = powerPart(variable, power);
  const coefficient = Math.abs(value);
  const sign = value < 0 ? "-" : signed ? "+" : "";
  return sign + (suffix && coefficient === 1 ? "" : String(coefficient)) + suffix;
}

function polynomialColumns(values: Coefficients, variable: PolynomialVariable, showZeros: boolean) {
  let leading = true;
  return values.slice().reverse().map((value, index) => {
    if (value === null || (!showZeros && !value)) return "";
    const result = polynomialTerm(value, values.length - 1 - index, variable, !leading);
    leading = false;
    return result;
  });
}

function degree(values: Coefficients, includeZero = false) {
  for (let i = values.length - 1; i >= 0; i--) {
    if (values[i] !== null && (includeZero || values[i] !== 0)) return i;
  }
  return -1;
}

export function buildPolynomialGame(operands: PolynomialOperands, variable: PolynomialVariable) {
  if (!validOperand("dividend", operands.dividend) || !validOperand("divisor", operands.divisor)) return null;
  const top = polynomialColumns(operands.dividend, variable, false).join("") || "0";
  const bottom = polynomialColumns(operands.divisor, variable, false).join("");
  const width = Math.max(1, degree(operands.dividend, true) + 1);
  const dividend = polynomialColumns(operands.dividend.slice(0, width), variable, true);
  if (!dividend.some(Boolean)) dividend[width - 1] = "0";
  const divisor = polynomialColumns(operands.divisor, variable, true).filter(Boolean);
  const actualDegree = Math.max(0, degree(operands.dividend));
  const activeDivisorDegree = degree(operands.divisor);
  const result = actualDegree >= activeDivisorDegree ? divisionWorking("polynomialLongDivision", { dividend: top, divisor: bottom }) : null;
  if (actualDegree >= activeDivisorDegree && !result) return null;

  const blank = (length: number) => Array<string>(length).fill("");
  // Keep explicitly authored zero terms visible. The exact solver receives
  // their mathematical values and supplies the same rows as Lesson Notes.
  const oldDivisorWidth = result?.divisorColumns ?? 0;
  const divisorPadding = blank(divisor.length);
  const rows = result ? result.rows.map((row) => ({
    ...row,
    values: row.role === "Dividend" ? [...divisor, ...dividend] :
      [...divisorPadding, ...blank(width - (row.values.length - oldDivisorWidth)), ...row.values.slice(oldDivisorWidth)],
  })) : [
    { role: "Quotient", values: [...divisorPadding, ...blank(width - 1), "0"] },
    { role: "Dividend", values: [...divisor, ...dividend] },
    { role: "Remainder", rule: true, values: [...divisorPadding, ...polynomialColumns(operands.dividend.slice(0, width), variable, false)] },
  ];
  if (!rows.at(-1)?.values.some(Boolean)) rows.at(-1)!.values[divisor.length + width - 1] = "0";

  const givenCells = rows[1].values.flatMap((value, c) => value ? ["1:" + c] : []);
  const grid = gridFromObject({
    objId: OBJECT_ID,
    nodeType: "mathVisual",
    family: "table",
    label: POLYNOMIAL_GAME_TITLE,
    afterLine: 0,
    attrs: { visual: "builderDivision", attrs: {
      mathBuilder: "polynomialLongDivision", radix: 10, rows, divisorColumns: divisor.length,
      divisorExpression: divisor.join(""), givenCells,
    } },
  });
  if (!grid) return null;
  const retained = new Set([...givenCells, ...(grid.staticCells ?? [])]);
  const cells = grid.cells.flatMap((row, r) => row.flatMap((value, c) => {
    const key = r + ":" + c;
    return value && !retained.has(key) ? [{ key, value }] : [];
  }));
  const groups = {
    row: generateTableLines(grid, "row").map((line) => line.cellKeys.filter((key) => !retained.has(key))).filter((keys) => keys.length),
    column: generateTableLines(grid, "column").map((line) => line.cellKeys.filter((key) => !retained.has(key))).filter((keys) => keys.length),
  };
  const group: TableGroup = {
    objId: OBJECT_ID, label: POLYNOMIAL_GAME_TITLE, orientation: "row", grid,
    retained: [...retained], memberLineIdxs: groups.row.map((_, i) => i),
    memberCellKeys: Object.fromEntries(groups.row.map((keys, i) => [i, keys])),
    subcellLineIdxs: {}, tableIndex: 1, branchPrefix: "T",
  };
  const quotient = rows[0].values.filter(Boolean).join("");
  const remainder = rows.at(-1)!.values.filter(Boolean).join("");
  return { group, cells, groups, quotient, remainder, dividend: dividend.filter(Boolean).join(""), divisor: divisor.join("") };
}

export type PolynomialGame = NonNullable<ReturnType<typeof buildPolynomialGame>>;

export function polynomialTiles(game: PolynomialGame, entries: TableEntries, key: string, orientation: "row" | "column") {
  const set = game.groups[orientation].find((keys) => keys.includes(key));
  return rearrangeStream(game.cells.filter((cell) => set?.includes(cell.key) && !entries[cell.key]));
}

export function polynomialMarks(game: PolynomialGame, entries: TableEntries) {
  return game.groups.row.filter((row) => row.every((key) => isCellCorrect(game.group, entries, key))).length;
}
