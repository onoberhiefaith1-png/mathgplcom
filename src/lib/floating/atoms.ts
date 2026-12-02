// Equation → node tree + flat atom list for the Highlight Generation system.
//
// The parser understands LaTeX-style structures (\frac, \sqrt, ^{...}, _{...},
// \left/\right, \cdot, \times, \pi, ...) and turns them into a small node tree
// that the renderer can draw as REAL mathematics (stacked fractions, radicals,
// superscripts). Raw LaTeX commands MUST NEVER reach the screen.
//
// At the same time it exposes a flat list of selectable leaf atoms with stable
// ids. The Highlight Generation engine (highlightEngine.ts) works on that flat
// list — its contract is unchanged.

import { readStructureAt } from "@/lib/notebook/mathTokens";
import { normaliseExponentSyntax } from "@/lib/notebook/exponentForm";
import { graphemes } from "@/lib/text/graphemes";

/** The whole user-perceived character starting at `i` (an emoji, including
 *  skin tones / ZWJ families / flags, is ONE grapheme — never half a
 *  surrogate pair, which would render as a replacement diamond). */
const graphemeAt = (s: string, i: number): string =>
  graphemes(s.slice(i, i + 32))[0] ?? (s[i] ?? "");

/** Structures kept whole as ONE atom. `\frac` and `\sqrt` are excluded — the
 *  flat parser already draws them as real stacked/radical mathematics with
 *  individually selectable parts. */
const WHOLE_STRUCTURE = new Set([
  "begin", "left",
  "sum", "prod", "coprod", "int", "iint", "iiint", "oint",
  "lim", "limsup", "liminf", "binom",
  "vec", "hat", "bar", "overline", "underline", "tilde", "dot", "ddot",
  "abs", "norm", "floor", "ceil", "overrightarrow",
]);

/** End index of a whole-structure token starting at `i`, else -1. */
const wholeStructureAt = (s: string, i: number): number => {
  const m = /^\\([A-Za-z]+)/.exec(s.slice(i));
  if (!m || !WHOLE_STRUCTURE.has(m[1])) return -1;
  return readStructureAt(s, i);
};

export type AtomKind =
  | "number"
  | "variable"
  | "operator"
  | "equality"
  | "bracket-open"
  | "bracket-close"
  | "exponent"      // attachment — renders as superscript
  | "subscript"     // attachment — renders as subscript
  | "fraction-bar"  // container marker (the rule between num and den)
  | "root-sign"     // container marker (the √)
  | "function-name"
  | "symbol"
  /** A whole mathematical structure (matrix, Σ/∫/lim with bounds, binom,
   *  accent, \left…\right group) held as ONE indivisible atom. Its `value`
   *  is the source LaTeX; the renderer draws it with `renderMathInline`,
   *  exactly as the Highlighting page does. */
  | "structure";

export interface Atom {
  id: string;
  value: string;
  kind: AtomKind;
  /** True for exponent/subscript — render small + raised/lowered. */
  attachment?: boolean;
  /** Raised by an enclosing script in the equation, independent of glyph shape. */
  raised?: boolean;
}

export type Node =
  | { kind: "leaf"; atom: Atom }
  | { kind: "frac"; bar: Atom; num: Node[]; den: Node[] }
  | { kind: "sqrt"; sign: Atom; radicand: Node[]; degree?: Node[] }
  | { kind: "bracket"; open: Atom; close: Atom; body: Node[] }
  /** A superscript or subscript whose body is itself mathematics (a fraction,
   *  a root, a nested power). The body is parsed, never shown as raw markup. */
  | { kind: "script"; sup: boolean; body: Node[] };

/* ───────── Unicode tables ───────── */

const SUP_MAP: Record<string, string> = {
  "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴",
  "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹",
  "+": "⁺", "-": "⁻", "−": "⁻", "=": "⁼",
  "(": "⁽", ")": "⁾", "n": "ⁿ", "i": "ⁱ",
};
const SUB_MAP: Record<string, string> = {
  "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄",
  "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉",
  "+": "₊", "-": "₋", "−": "₋", "=": "₌",
};
const SUP_CHARS = "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ";
const SUP_BODY = Object.fromEntries(Object.entries(SUP_MAP).map(([plain, glyph]) => [glyph, plain]));
export const exponentAtomBody = (value: string): string =>
  [...value].map((glyph) => SUP_BODY[glyph] ?? glyph).join("");

const SUB_CHARS = "₀₁₂₃₄₅₆₇₈₉₊₋₌";

const toSuperStr = (s: string): string | null => {
  if (!s) return null;
  const out: string[] = [];
  for (const ch of s) {
    const m = SUP_MAP[ch];
    if (!m) return null;
    out.push(m);
  }
  return out.join("");
};
const toSubStr = (s: string): string | null => {
  if (!s) return null;
  const out: string[] = [];
  for (const ch of s) {
    const m = SUB_MAP[ch];
    if (!m) return null;
    out.push(m);
  }
  return out.join("");
};

const CMD_LETTERS: Record<string, [string, AtomKind]> = {
  alpha: ["α", "variable"], beta: ["β", "variable"], gamma: ["γ", "variable"],
  delta: ["δ", "variable"], epsilon: ["ε", "variable"], zeta: ["ζ", "variable"],
  eta: ["η", "variable"], theta: ["θ", "variable"], iota: ["ι", "variable"],
  kappa: ["κ", "variable"], lambda: ["λ", "variable"], mu: ["μ", "variable"],
  nu: ["ν", "variable"], xi: ["ξ", "variable"], pi: ["π", "variable"],
  rho: ["ρ", "variable"], sigma: ["σ", "variable"], tau: ["τ", "variable"],
  upsilon: ["υ", "variable"], phi: ["φ", "variable"], chi: ["χ", "variable"],
  psi: ["ψ", "variable"], omega: ["ω", "variable"],
  Alpha: ["Α", "variable"], Beta: ["Β", "variable"], Gamma: ["Γ", "variable"],
  Delta: ["Δ", "variable"], Theta: ["Θ", "variable"], Lambda: ["Λ", "variable"],
  Pi: ["Π", "variable"], Sigma: ["Σ", "variable"], Phi: ["Φ", "variable"],
  Omega: ["Ω", "variable"],
  infty: ["∞", "symbol"],
};
const CMD_OPS: Record<string, [string, AtomKind]> = {
  cdot: ["·", "operator"], times: ["×", "operator"], div: ["÷", "operator"],
  pm: ["±", "operator"], mp: ["∓", "operator"],
  leq: ["≤", "equality"], geq: ["≥", "equality"], neq: ["≠", "equality"],
  approx: ["≈", "equality"], to: ["→", "operator"],
};
const CMD_FUNCS = new Set([
  "sin", "cos", "tan", "csc", "sec", "cot",
  "arcsin", "arccos", "arctan",
  "log", "ln", "exp", "lim", "max", "min", "gcd", "lcm",
]);
// LaTeX spacing / formatting commands — silently dropped.
const CMD_SKIP = new Set([",", ";", ":", "!", "quad", "qquad", "displaystyle", "textstyle"]);

const isDigit = (c: string) => c >= "0" && c <= "9";
const isAlpha = (c: string) => /[A-Za-z]/.test(c);

/** Multi-character Physics units, longest first. Only recognised directly
 *  after a number and a space, so algebra like "m/s" between variables is
 *  untouched and Maths tokenising is unchanged. */
export const PHYSICS_COMPOUND_UNITS = [
  "J/(kg·K)", "J/(mol·K)", "W/(m²·K⁴)", "N·m²/kg²", "N·m²/C²", "kg·m/s", "kg·m²",
  "m/s²", "m/s", "km/h", "kg/m³", "g/cm³", "N/m²", "N/m", "N/C", "N·m", "N·s", "J/kg", "J/K",
  "rad/s²", "rad/s", "Ω·m", "F/m", "H/m", "K⁻¹", "s⁻¹", "m³", "m²", "cm³", "cm²",
  "kg", "km", "cm", "mm", "µm", "nm", "kN", "MN", "kJ", "MJ", "kW", "MW", "kPa", "Pa",
  "Hz", "kHz", "MHz", "mA", "µA", "kV", "mV", "kΩ", "MΩ", "µF", "nF", "pF", "Wb", "mol", "°C", "min",
].sort((a, b) => b.length - a.length);

interface LeafLike { kind: string; atom?: { kind: string } }
const CHEM_ELEMENTS = new Set((
  "H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr " +
  "Rb Sr Ag Cd Sn Sb I Xe Cs Ba Pt Au Hg Pb Bi U"
).split(" "));
/**
 * A real chemical formula or ion (H₂O, SO₄²⁻, Na⁺, Ca(OH)₂) stays ONE chip.
 * Strict so Maths is unchanged: it must contain Unicode subscripts or a
 * charge, and either ≥2 element symbols or a charge. "x₂", "A₁", "B₁" never match.
 */
export function chemFormulaAt(s: string, i: number): number {
  if (!/[A-Z(]/.test(s[i] ?? "")) return -1;
  let j = i, elements = 0, hasSub = false, depth = 0;
  while (j < s.length) {
    const c = s[j];
    if (c === "(") { depth++; j++; continue; }
    if (c === ")" && depth > 0) { depth--; j++; continue; }
    if (/[A-Z]/.test(c)) {
      const two = s.slice(j, j + 2);
      const sym = /[a-z]/.test(s[j + 1] ?? "") && CHEM_ELEMENTS.has(two) ? two : c;
      if (!CHEM_ELEMENTS.has(sym)) return -1;
      elements++; j += sym.length; continue;
    }
    if (/[₀-₉]/.test(c)) { hasSub = true; j++; continue; }
    break;
  }
  if (depth !== 0 || elements === 0) return -1;
  let charge = false;
  const m = s.slice(j).match(/^[⁰¹²³⁴-⁹]*[⁺⁻]/);
  if (m) { charge = true; j += m[0].length; }
  if (/[a-z0-9]/.test(s[j] ?? "")) return -1;
  if (!(charge || (hasSub && elements >= 2))) return -1;
  const st = s.slice(j).match(/^\((aq|s|l|g)\)/);
  if (st) j += st[0].length;
  return j;
}

function physicsUnitAt(s: string, i: number, out: LeafLike[]): number {
  const prev = out[out.length - 1];
  if (!prev || prev.kind !== "leaf" || prev.atom?.kind !== "number") return -1;
  if (!/\s/.test(s[i - 1] ?? "")) return -1;
  for (const u of PHYSICS_COMPOUND_UNITS) {
    if (!s.startsWith(u, i)) continue;
    const next = s[i + u.length] ?? "";
    if (/[A-Za-z0-9]/.test(next)) continue;
    return i + u.length;
  }
  return -1;
}

const matchGroupEnd = (s: string, i: number, open = "{", close = "}"): number => {
  if (s[i] !== open) return -1;
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    if (s[j] === open) depth++;
    else if (s[j] === close) {
      depth--;
      if (depth === 0) return j + 1;
    }
  }
  return -1;
};

/* ───────── Parser ───────── */

class Parser {
  i = 0;
  counter = 0;
  s: string;
  constructor(src: string, public lineId: string) {
    this.s = normaliseExponentSyntax(String(src ?? ""));
  }

  atom(value: string, kind: AtomKind, attachment = false): Atom {
    return { id: `${this.lineId}:a${this.counter++}`, value, kind, attachment };
  }

  parseRoot(): Node[] { return this.parseSequence(null); }

  /** stopChars: any single char in this string ends the sequence. */
  parseSequence(stopChars: string | null): Node[] {
    const out: Node[] = [];
    while (this.i < this.s.length) {
      const c = this.s[this.i];
      if (stopChars && stopChars.includes(c)) break;
      if (/\s/.test(c)) { this.i++; continue; }

      if (c === "\\") {
        // A complete structure the flat parser cannot draw (matrix, Σ/∫/lim
        // with bounds, binom, accent, \left…\right) is ONE atom carrying its
        // source LaTeX. Never chop it into characters.
        const end = wholeStructureAt(this.s, this.i);
        if (end > this.i) {
          out.push({ kind: "leaf", atom: this.atom(this.s.slice(this.i, end), "structure") });
          this.i = end;
          continue;
        }
        this.parseCommand(out);
        continue;
      }

      // Curly braces are visible mathematical punctuation (sets, chemistry
      // groups, piecewise notation), not disposable LaTeX scaffolding. Pair
      // them exactly like round and square brackets so a teacher can select
      // either brace and the complete structure survives into the chip.
      if (c === "{") {
        const open = this.atom("{", "bracket-open");
        this.i++;
        const body = this.parseSequence((stopChars ?? "") + "}");
        if (this.s[this.i] === "}") {
          const close = this.atom("}", "bracket-close");
          this.i++;
          out.push({ kind: "bracket", open, close, body });
        } else {
          out.push({ kind: "leaf", atom: open });
          out.push(...body);
        }
        continue;
      }
      if (c === "}") { this.i++; continue; }

      // ^ / _ — a single supported character becomes a Unicode super/sub.
      // Anything richer (a fraction, a root, a nested power) is parsed as its
      // own raised or lowered mathematics. The caret and the raw command must
      // never become the text of the exponent.
      if (c === "^" || c === "_") {
        const isExp = c === "^";
        this.i++;
        const body = this.readScriptSource();
        const conv = isExp ? (body.length === 1 ? toSuperStr(body) : null) : toSubStr(body);
        if (conv) {
          out.push({ kind: "leaf", atom: this.atom(conv, isExp ? "exponent" : "subscript", true) });
          continue;
        }
        if (body.trim()) {
          const nested = new Parser(body, this.lineId);
          nested.counter = this.counter;
          const nodes = nested.parseRoot();
          this.counter = nested.counter;
          if (nodes.length) out.push({ kind: "script", sup: isExp, body: nodes });
        }
        continue;
      }

      // Unicode superscript / subscript run
      if (SUP_CHARS.includes(c)) {
        let j = this.i;
        while (j < this.s.length && SUP_CHARS.includes(this.s[j])) j++;
        out.push({ kind: "leaf", atom: this.atom(this.s.slice(this.i, j), "exponent", true) });
        this.i = j; continue;
      }
      if (SUB_CHARS.includes(c)) {
        let j = this.i;
        while (j < this.s.length && SUB_CHARS.includes(this.s[j])) j++;
        out.push({ kind: "leaf", atom: this.atom(this.s.slice(this.i, j), "subscript", true) });
        this.i = j; continue;
      }

      // Chemical formula / ion ("H₂O", "SO₄²⁻(aq)") stays ONE chip.
      const chemEnd = chemFormulaAt(this.s, this.i);
      if (chemEnd > this.i) {
        out.push({ kind: "leaf", atom: this.atom(this.s.slice(this.i, chemEnd), "symbol") });
        this.i = chemEnd; continue;
      }

      // Physics compound unit written after a number ("15 m/s²", "4200 J/(kg·K)")
      // stays ONE chip so it is never split into letters and operators.
      const unitEnd = physicsUnitAt(this.s, this.i, out);
      if (unitEnd > this.i) {
        out.push({ kind: "leaf", atom: this.atom(this.s.slice(this.i, unitEnd), "symbol") });
        this.i = unitEnd; continue;
      }

      // Numbers
      if (isDigit(c) || (c === "." && isDigit(this.s[this.i + 1] ?? ""))) {
        let j = this.i;
        while (j < this.s.length && (isDigit(this.s[j]) || this.s[j] === ".")) j++;
        out.push({ kind: "leaf", atom: this.atom(this.s.slice(this.i, j), "number") });
        this.i = j; continue;
      }

      // Letters (single-letter variables — algebra convention)
      if (isAlpha(c)) {
        out.push({ kind: "leaf", atom: this.atom(c, "variable") });
        this.i++; continue;
      }

      // Brackets — pair them into a single `bracket` node so the highlight
      // engine's Structure Rule can keep them together.
      if (c === "(" || c === "[") {
        const openChar = c;
        const closeChar = openChar === "(" ? ")" : "]";
        const open = this.atom(openChar, "bracket-open");
        this.i++;
        // Append closeChar to current stopChars so nested parsing terminates.
        const innerStop = (stopChars ?? "") + closeChar;
        const body = this.parseSequence(innerStop);
        if (this.s[this.i] === closeChar) {
          const close = this.atom(closeChar, "bracket-close");
          this.i++;
          out.push({ kind: "bracket", open, close, body });
        } else {
          // Unmatched opener — fall back to a plain leaf.
          out.push({ kind: "leaf", atom: open });
          out.push(...body);
        }
        continue;
      }
      if (c === ")" || c === "]" || c === "}") {
        // Unmatched closer at top level — emit as leaf so it's still visible.
        out.push({ kind: "leaf", atom: this.atom(c, "bracket-close") });
        this.i++; continue;
      }

      if (c === "=" || c === "<" || c === ">" || c === "≤" || c === "≥" || c === "≠") {
        out.push({ kind: "leaf", atom: this.atom(c, "equality") });
        this.i++; continue;
      }

      if ("+-−–±×·÷*".includes(c)) {
        const norm =
          c === "*" ? "×" :
          (c === "-" || c === "–") ? "−" :
          c;
        out.push({ kind: "leaf", atom: this.atom(norm, "operator") });
        this.i++; continue;
      }

      if (c === "/") {
        out.push({ kind: "leaf", atom: this.atom("/", "fraction-bar") });
        this.i++; continue;
      }
      if (c === "√") {
        const sign = this.atom("√", "root-sign");
        this.i++;
        const radicand = this.parseGroupOrNext();
        out.push({ kind: "sqrt", sign, radicand });
        continue;
      }

      // Identity token (emoji, or any other single symbol). Step by whole
      // grapheme so an emoji stays ONE selectable atom.
      const g = graphemeAt(this.s, this.i) || c;
      out.push({ kind: "leaf", atom: this.atom(g, "symbol") });
      this.i += g.length;
    }
    return out;
  }

  /** The source of one exponent or subscript: `{...}`, `(...)`, `\frac...`, or one character. */
  readScriptSource(): string {
    const s = this.s;
    const i = this.i;
    if (s[i] === "{") {
      const end = matchGroupEnd(s, i);
      if (end > 0) {
        this.i = end;
        return s.slice(i + 1, end - 1);
      }
    }
    if (s[i] === "(") {
      const end = matchGroupEnd(s, i, "(", ")");
      if (end > 0) {
        this.i = end;
        return s.slice(i + 1, end - 1);
      }
    }
    if (s[i] === "\\") {
      const cmd = /^(?:\\dfrac|\\tfrac|\\frac)/.exec(s.slice(i));
      if (cmd) {
        let p = i + cmd[0].length;
        const take = (): boolean => {
          while (s[p] === " ") p++;
          if (s[p] === "{") {
            const end = matchGroupEnd(s, p);
            if (end < 0) return false;
            p = end;
            return true;
          }
          if (s[p] === "\\") {
            const name = /^\\[A-Za-z]+/.exec(s.slice(p));
            if (!name) return false;
            p += name[0].length;
            return true;
          }
          if (p < s.length && /[0-9A-Za-z]/.test(s[p])) { p += 1; return true; }
          return false;
        };
        if (take() && take()) {
          this.i = p;
          return s.slice(i, p);
        }
      }
    }
    return this.readBraceOrChar();
  }

  readBraceOrChar(): string {
    if (this.s[this.i] === "{") {
      let depth = 0, j = this.i, body = "";
      for (; j < this.s.length; j++) {
        const ch = this.s[j];
        if (ch === "{") { depth++; if (depth === 1) continue; }
        else if (ch === "}") { depth--; if (depth === 0) { j++; break; } }
        body += ch;
      }
      this.i = j;
      return body;
    }
    if (this.i < this.s.length) {
      const c = graphemeAt(this.s, this.i); this.i += c.length; return c;
    }
    return "";
  }

  parseGroup(): Node[] {
    if (this.s[this.i] !== "{") return [];
    this.i++;
    const body = this.parseSequence("}");
    if (this.s[this.i] === "}") this.i++;
    return body;
  }

  /** {…} group OR single next atom — used for bare √x. */
  parseGroupOrNext(): Node[] {
    if (this.s[this.i] === "{") return this.parseGroup();
    const oneChar = graphemeAt(this.s, this.i);
    if (!oneChar) return [];
    const saved = this.s;
    const before = this.i;
    this.s = oneChar;
    this.i = 0;
    const nodes = this.parseSequence(null);
    this.s = saved;
    this.i = before + oneChar.length;
    return nodes;
  }

  parseCommand(out: Node[]) {
    this.i++; // consume backslash
    let name = "";
    while (this.i < this.s.length && /[A-Za-z]/.test(this.s[this.i])) {
      name += this.s[this.i]; this.i++;
    }
    if (!name) {
      const c = this.s[this.i] ?? "";
      if (CMD_SKIP.has(c)) this.i++;
      return;
    }
    if (name === "frac" || name === "dfrac" || name === "tfrac") {
      const num = this.parseGroup();
      const den = this.parseGroup();
      const bar = this.atom("/", "fraction-bar");
      out.push({ kind: "frac", bar, num, den });
      return;
    }
    if (name === "sqrt") {
      let degree: Node[] | undefined;
      if (this.s[this.i] === "[") {
        this.i++;
        degree = this.parseSequence("]");
        if (this.s[this.i] === "]") this.i++;
      }
      const sign = this.atom("√", "root-sign");
      const radicand = this.parseGroup();
      out.push({ kind: "sqrt", sign, radicand, degree });
      return;
    }
    if (name === "left" || name === "right") {
      if (this.s[this.i] === ".") this.i++;
      return;
    }
    if (CMD_OPS[name]) {
      const [v, k] = CMD_OPS[name];
      out.push({ kind: "leaf", atom: this.atom(v, k) });
      return;
    }
    if (CMD_LETTERS[name]) {
      const [v, k] = CMD_LETTERS[name];
      out.push({ kind: "leaf", atom: this.atom(v, k) });
      return;
    }
    if (CMD_FUNCS.has(name)) {
      out.push({ kind: "leaf", atom: this.atom(name, "function-name") });
      return;
    }
    if (CMD_SKIP.has(name)) return;

    // LOSSLESS FALLBACK: an unfamiliar command is still teacher-authored
    // mathematical/scientific notation. Keep the command and every balanced
    // argument/script as one opaque structure atom instead of deleting it.
    let end = this.i;
    for (;;) {
      while (this.s[end] === " ") end++;
      if (this.s[end] === "{" || this.s[end] === "[") {
        const open = this.s[end];
        const close = open === "{" ? "}" : "]";
        let depth = 0;
        let j = end;
        for (; j < this.s.length; j++) {
          if (this.s[j] === open) depth++;
          else if (this.s[j] === close && --depth === 0) { j++; break; }
        }
        if (depth !== 0) break;
        end = j;
        continue;
      }
      if ((this.s[end] === "_" || this.s[end] === "^") && end + 1 < this.s.length) {
        end++;
        continue;
      }
      break;
    }
    out.push({ kind: "leaf", atom: this.atom(`\\${name}${this.s.slice(this.i, end)}`, "structure") });
    this.i = end;
  }
}

/* ───────── Public API ───────── */

export const parseNodes = (equation: string, lineId: string): Node[] =>
  new Parser(String(equation ?? ""), lineId).parseRoot();

/** DFS in visual reading order: num, bar, den for fractions; sign, degree,
 *  radicand for roots; open, body, close for brackets. */
export const flattenAtoms = (nodes: Node[]): Atom[] => {
  const out: Atom[] = [];
  const walk = (ns: Node[], raised = false) => {
    const add = (atom: Atom) => out.push(raised ? { ...atom, raised: true } : atom);
    for (const n of ns) {
      if (n.kind === "leaf") add(n.atom);
      else if (n.kind === "frac") {
        walk(n.num, raised);
        add(n.bar);
        walk(n.den, raised);
      } else if (n.kind === "sqrt") {
        add(n.sign);
        if (n.degree) walk(n.degree, raised);
        walk(n.radicand, raised);
      } else if (n.kind === "bracket") {
        add(n.open);
        walk(n.body, raised);
        add(n.close);
      } else if (n.kind === "script") {
        walk(n.body, raised || n.sup);
      }
    }
  };
  walk(nodes);
  return out;
};

export const parseAtoms = (equation: string, lineId: string): Atom[] =>
  flattenAtoms(parseNodes(equation, lineId));

export const atomsToText = (atoms: Atom[]): string =>
  atoms.map((a) => a.value).join("");

/** Best-effort: greedily match legacy filler strings against contiguous runs
 *  of atoms so chip→atom hover rings still work for old data. */
export const reconstructAtomIds = (atoms: Atom[], fillers: string[]): string[][] => {
  const out: string[][] = [];
  const strip = (s: string) => s.replace(/\s+/g, "");
  let p = 0;
  const claimed = new Set<string>();
  for (const f of fillers) {
    const target = strip(f);
    const withScript = /\^\{[^{}]+\}/.test(target);
    const plainTarget = withScript
      ? target.replace(/\^\{([^{}]+)\}/g, "$1").replace(/−/g, "-")
      : target;
    let matched: string[] = [];
    for (let offset = 0; offset < atoms.length; offset++) {
      const start = (p + offset) % atoms.length;
      let buf = "";
      let sawRaised = false;
      const ids: string[] = [];
      for (let j = start; j < atoms.length; j++) {
        const atom = atoms[j];
        if (claimed.has(atom.id)) break;
        sawRaised ||= !!atom.raised || atom.kind === "exponent";
        buf += withScript ? exponentAtomBody(atom.value).replace(/−/g, "-") : atom.value;
        ids.push(atom.id);
        if (strip(buf) === plainTarget && (!withScript || sawRaised)) { matched = ids; p = j + 1; break; }
        if (strip(buf).length > plainTarget.length) break;
      }
      if (matched.length) break;
    }
    for (const id of matched) claimed.add(id);
    out.push(matched);
  }
  return out;
};
