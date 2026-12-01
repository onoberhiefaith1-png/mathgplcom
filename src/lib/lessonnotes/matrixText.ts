// NB-17: deterministic matrix recogniser for AI Edit / Copilot output and
// pasted text. Whatever shape a matrix arrives in — "[K 3; 2 5]", "(2 1 ; 3 2)",
// "[[2,1],[3,2]]", ChatGPT rows "| 2 1 |" / "[2 1]\n[3 2]", drawn brackets
// "⎡2 1⎤ / ⎣3 2⎦", "\left[\begin{array}{cc}…\end{array}\right]", or bare rows
// of numbers under "Find the inverse of the matrix" — it is rewritten to ONE
// LaTeX matrix environment on the line it belongs to. aiTextToNodes turns that
// environment into the same `mathStructure` matrix node the Matrix tool
// inserts by hand, so it never depends on the model getting the format right.

const CELL = String.raw`[-−+]?(?:\d+(?:\.\d+)?(?:\/\d+)?|[A-Za-z](?:\d)?|\d+[A-Za-z])`;
const CELL_RE = new RegExp(`^${CELL}$`);
const KEYWORD = /\b(matri(?:x|ces)|det(?:erminant)?|inverse|transpose|adjoint|adj|cofactor)\b/i;
const OPTION_ONLY = /^\s*(?:\(?[A-Fa-f][.)]|\([A-Fa-f]\))\s*$/;
const QUESTION_START = /^\s*(?:\*\*)?\s*(?:question\s*)?\d{1,3}\s*[.):]/i;

type Env = "bmatrix" | "pmatrix" | "vmatrix";
const ENV_OF: Record<string, Env> = { "[": "bmatrix", "(": "pmatrix", "|": "vmatrix" };

function cellsOf(row: string): string[] | null {
  const cells = row.trim().split(/\s*,\s*|\s+/).filter(Boolean).map((c) => c.replace(/−/g, "-"));
  if (cells.length < 2 || cells.length > 5) return null;
  return cells.every((c) => CELL_RE.test(c)) ? cells : null;
}

function latex(env: Env, rows: string[][]): string {
  return `\\begin{${env}}${rows.map((r) => r.join(" & ")).join(" \\\\ ")}\\end{${env}}`;
}

function square(rows: string[][] | null): rows is string[][] {
  return !!rows && rows.length >= 2 && rows.length <= 5 && rows.every((r) => r.length === rows[0].length);
}

/** One-line forms: "[K 3; 2 5]", "(2 1 ; 3 2)", "|2 1; 3 2|", "[[2,1],[3,2]]". */
function inlineForms(line: string): string {
  let out = line.replace(/\[\s*\[([^\[\]]+)\]\s*(?:,\s*\[([^\[\]]+)\]\s*)+\]/g, (m) => {
    const rows = [...m.matchAll(/\[([^\[\]]+)\]/g)].map((r) => cellsOf(r[1]));
    return rows.every(Boolean) && square(rows as string[][]) ? latex("bmatrix", rows as string[][]) : m;
  });
  out = out.replace(/([\[(|])([^\[\]()|;\n]+(?:;[^\[\]()|;\n]+)+)([\])|])/g, (m, open: string, body: string, close: string) => {
    if ((open === "[" && close !== "]") || (open === "(" && close !== ")") || (open === "|" && close !== "|")) return m;
    const rows = body.split(";").map(cellsOf);
    return rows.every(Boolean) && square(rows as string[][]) ? latex(ENV_OF[open], rows as string[][]) : m;
  });
  // \left[ \begin{array}{cc} … \end{array} \right]  →  bmatrix
  out = out.replace(/\\left\s*([\[(|])\s*\\begin\{(?:array\}\{[lcr|]+|matrix)\}([\s\S]*?)\\end\{(?:array|matrix)\}\s*\\right\s*[\])|]/g,
    (_m, open: string, body: string) => `\\begin{${ENV_OF[open]}}${body.trim()}\\end{${ENV_OF[open]}}`);
  return out;
}

const DRAWN_OPEN = "⎡⎢⎣⎛⎜⎝┌│└";
const DRAWN_CLOSE = "⎤⎥⎦⎞⎟⎠┐│┘";
type Row = { prefix: string; env: Env; cells: string[]; suffix: string };

/** A line that is one drawn matrix row, optionally with text before/after. */
function rowOf(line: string): Row | null {
  const m = line.match(new RegExp(`^(.*?)([\\[(|${DRAWN_OPEN}])([^\\[\\]()|${DRAWN_OPEN}${DRAWN_CLOSE}]+)([\\])|${DRAWN_CLOSE}])(.*)$`));
  if (!m) return null;
  const [, prefix, open, body, close, suffix] = m;
  const cells = cellsOf(body);
  if (!cells) return null;
  const drawn = DRAWN_OPEN.includes(open);
  if (!drawn && !((open === "[" && close === "]") || (open === "(" && close === ")") || (open === "|" && close === "|"))) return null;
  if (/[|\[\]]/.test(suffix) || /[|]/.test(prefix)) return null; // a table row, not a matrix row
  const env: Env = drawn ? (/[⎛⎜⎝]/.test(open) ? "pmatrix" : /[│]/.test(open) ? "vmatrix" : "bmatrix") : ENV_OF[open];
  return { prefix, env, cells, suffix };
}

/** Rewrite every recognisable matrix in `text` to a LaTeX matrix environment. */
export function matricesToLatex(text: string): string {
  if (!text) return text;
  const lines = text.replace(/\r\n/g, "\n").split("\n").map(inlineForms);
  const out: string[] = [];
  let context = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (QUESTION_START.test(line)) context = KEYWORD.test(line);
    else if (KEYWORD.test(line)) context = true;
    // Drawn rows: two or more consecutive rows with the same width.
    const first = rowOf(line);
    if (first) {
      const group: Row[] = [first];
      for (let j = i + 1; j < lines.length; j++) {
        const r = rowOf(lines[j]);
        if (!r || r.cells.length !== first.cells.length || (r.env !== first.env && !/[⎡⎢⎣⎛⎜⎝┌└]/.test(lines[j]))) break;
        group.push(r);
      }
      if (group.length >= 2 && (group[0].env !== "vmatrix" || group.length <= 5)) {
        const prefix = group.map((g) => g.prefix.trim()).filter(Boolean).join(" ");
        const suffix = group.map((g) => g.suffix.trim()).filter(Boolean).join(" ");
        // "| 2 1 |" is a determinant only when the text says so; otherwise it is
        // ChatGPT's way of drawing a matrix's rows.
        const env = group[0].env === "vmatrix" && !/\bdet/i.test(`${prefix} ${out[out.length - 1] ?? ""}`) && !/[│]/.test(line)
          ? "bmatrix" : group[0].env;
        i = joinTail(lines, i + group.length - 1, emit(out, `${leading(line)}${prefix ? `${prefix} ` : ""}${latex(env, group.map((g) => g.cells))}${suffix ? ` ${suffix}` : ""}`));
        continue;
      }
    }
    // Bare rows of numbers right under a matrix question ("the matrix\n2 1\n3 2")
    // or under a bare option label ("A.\n2 1\n3 2").
    const bare = context ? cellsOf(line) : null;
    if (bare && /^\s*\S/.test(line)) {
      const rows = [bare];
      for (let j = i + 1; j < lines.length; j++) {
        const r = cellsOf(lines[j]);
        if (!r || r.length !== bare.length) break;
        rows.push(r);
      }
      const prev = out[out.length - 1] ?? "";
      if (square(rows) && rows.length <= 4 && (OPTION_ONLY.test(prev) || KEYWORD.test(prev) || /[:=]\s*$/.test(prev))) {
        i = joinTail(lines, i + rows.length - 1, emit(out, latex("bmatrix", rows)));
        continue;
      }
    }
    out.push(line);
  }
  return out.join("\n");
}

const leading = (line: string) => line.match(/^\s*/)![0];

/** A matrix right after a bare option label ("A.") or a stem that leads into
 *  it ("the matrix", "det", "A =") joins that line, so the option IS the
 *  matrix and the stem stays one sentence. Returns the output array. */
function emit(out: string[], line: string): string[] {
  const prev = out[out.length - 1];
  const leadsIn = prev != null && prev.trim() && !QUESTION_ONLY.test(prev) &&
    (OPTION_ONLY.test(prev) || /(?:\bmatri(?:x|ces)|\bdet(?:erminant)?|\bof|\bis|=|:)\s*$/i.test(prev));
  if (leadsIn) out[out.length - 1] = `${prev.trimEnd()} ${line.trim()}`;
  else out.push(line);
  return out;
}

const QUESTION_ONLY = /^\s*(?:\*\*)?\s*(?:question\s*)?\d{1,3}\s*[.):]?\s*(?:\*\*)?\s*$/i;

/** "= 14, find k." left on the line under the matrix rejoins it. */
function joinTail(lines: string[], last: number, out: string[]): number {
  const next = lines[last + 1];
  if (next != null && /^\s*[=,.;?]/.test(next)) {
    out[out.length - 1] = `${out[out.length - 1].trimEnd()} ${next.trim()}`;
    return last + 1;
  }
  return last;
}
