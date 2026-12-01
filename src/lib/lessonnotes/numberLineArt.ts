// ONE number-line model for every surface: AI Edit output, the lesson-note
// renderer, the copy into MCQ / Academia, and the MCQ stem/option renderer.
//
// A text number line is an arrow line ("<--|--|--o====>", "←────●═══○────→",
// "|----|----o---->") plus a label row ("-1  0  1  2"), above or below it.
// Pasting usually breaks the spacing between the two, so positions are never
// read from columns when they can be avoided: the k-th label belongs to the
// k-th tick/circle of the line. The line is then rebuilt to the standard —
// equal spacing, each label centred under its tick, the circle on its value,
// the ray pointing the right way — as an SVG, and as canonical monospace text
// with exactly one tick or circle per label, which survives trimming and
// whitespace collapse anywhere it is copied.

export type NumberLineTick = { value: number; label: string };
export type NumberLineMark = { value: number; closed: boolean };
export type NumberLineArt = {
  ticks: NumberLineTick[];
  marks: NumberLineMark[];
  /** Shaded runs; null means the run continues to that arrow. */
  shaded: Array<[number | null, number | null]>;
};

const LINE = "\\-─—–=═━_~";
const TICK = "|┼┴┬╋┃│+";
const OPEN = "oO○◯";
const CLOSED = "●•◉⬤*";
const ARROW_L = "<←◄◀⟵⇐↤";
const ARROW_R = ">→►▶⟶⇒↦➜➔";
const HEAVY = /[=═━▬]/;
const RAY_CHARS = new RegExp(`^[\\s${LINE}${TICK}${OPEN}${CLOSED}${ARROW_L}${ARROW_R}▬]+$`);
const isTick = (ch: string) => TICK.includes(ch);
const isOpen = (ch: string) => OPEN.includes(ch);
const isClosed = (ch: string) => CLOSED.includes(ch);
const isLineCh = (ch: string) => LINE.includes(ch) || ch === "▬";

/** The arrow line of a text number line, in any of the usual drawings. */
export function isNumberLineRay(line: string): boolean {
  const t = String(line ?? "").replace(/\u00a0/g, " ").trim();
  if (t.length < 4 || !RAY_CHARS.test(t)) return false;
  const chars = Array.from(t);
  const lines = chars.filter(isLineCh).length;
  const features = chars.filter((ch) => isTick(ch) || isOpen(ch) || isClosed(ch) || ARROW_L.includes(ch) || ARROW_R.includes(ch)).length;
  if (lines < 3 || !features) return false;
  // A bare "o" or "*" only counts as a circle when it sits on the line.
  if (/^[oO*]|[oO*]$/.test(t) && !/[|┼○●<>←→]/.test(t)) return false;
  return true;
}

/** A row holding only the numbers written along a number line. */
export function isNumberLineLabelRow(line: string): boolean {
  const t = String(line ?? "").replace(/\u00a0/g, " ");
  return /\d/.test(t) && /^\s*[−–-]?\d[\d\s.,/−–-]*$/.test(t);
}

function labelTokens(row: string): Array<NumberLineTick & { col: number }> {
  const out: Array<NumberLineTick & { col: number }> = [];
  const re = /[−–-]?\d+(?:\.\d+)?(?:\/\d+)?/g;
  const text = row.replace(/\u00a0/g, " ");
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const raw = m[0].replace(/^[–-]/, "−");
    const ascii = raw.replace("−", "-");
    const value = ascii.includes("/")
      ? Number(ascii.split("/")[0]) / Number(ascii.split("/")[1])
      : Number(ascii);
    if (!Number.isFinite(value)) return [];
    out.push({ value, label: raw, col: m.index + m[0].length / 2 });
  }
  return out;
}

/** Read an arrow line plus its label row; null when it cannot be read. */
export function parseNumberLineArt(ray: string, labelRow: string): NumberLineArt | null {
  if (!isNumberLineRay(ray) || !isNumberLineLabelRow(labelRow)) return null;
  const chars = Array.from(ray.replace(/\u00a0/g, " ").replace(/\s+$/, ""));
  const tokens = labelTokens(labelRow);
  if (!tokens.length) return null;
  for (let i = 1; i < tokens.length; i++) if (tokens[i].value <= tokens[i - 1].value) return null;
  const stations = chars.map((ch, i) => (isTick(ch) || isOpen(ch) || isClosed(ch) ? i : -1)).filter((i) => i >= 0);
  const circles = stations.filter((i) => !isTick(chars[i]));
  let valueAt: (col: number) => number;
  if (stations.length === tokens.length) {
    // One tick or circle per label: the k-th label is the k-th station,
    // whatever the spacing (pasting breaks it; this does not).
    valueAt = (col) => tokens[stations.indexOf(col)].value;
  } else if (/ {2,}/.test(labelRow.replace(/\u00a0/g, " ").trim()) && stations.length > 1) {
    // Spaced labels but a different number of ticks: the circle sits under
    // the label in its column.
    valueAt = (col) => tokens.reduce((best, t) => Math.abs(t.col - col) < Math.abs(best.col - col) ? t : best).value;
  } else {
    // Collapsed labels: the circle is the same fraction of the way along.
    const ends = chars.map((ch, i) => (ch.trim() ? i : -1)).filter((i) => i >= 0);
    const a = stations.length > 1 ? stations[0] : ends[0] ?? 0;
    const b = stations.length > 1 ? stations[stations.length - 1] : ends[ends.length - 1] ?? 1;
    valueAt = (col) => tokens[Math.max(0, Math.min(tokens.length - 1,
      Math.round(((col - a) / Math.max(1, b - a)) * (tokens.length - 1))))].value;
  }
  if (!circles.length && stations.length !== tokens.length) return null;
  const marks = circles.map((c) => ({ value: valueAt(c), closed: isClosed(chars[c]) }));
  for (let i = 1; i < marks.length; i++) if (marks[i].value <= marks[i - 1].value) return null;

  // Shading: heavy strokes (═ =) mark the solution set. With none, a single
  // arrowhead or a line drawn on one side only shows the direction.
  const cuts = [-1, ...circles, chars.length];
  const runs = cuts.slice(0, -1).map((c, i) => chars.slice(c + 1, cuts[i + 1]));
  const weight = runs.map((run) => run.filter((ch) => HEAVY.test(ch)).length);
  const heavy = runs.map((run, i) => {
    const l = run.filter(isLineCh).length;
    const others = weight.some((w, j) => j !== i && w > 0);
    return weight[i] > 0 && (weight[i] * 2 >= l || !others);
  });
  let shadedRuns = heavy;
  if (!heavy.some(Boolean) && circles.length) {
    const hasL = chars.some((ch) => ARROW_L.includes(ch));
    const hasR = chars.some((ch) => ARROW_R.includes(ch));
    const drawn = runs.map((run) => run.some(isLineCh));
    if (circles.length === 1) {
      if (hasR && !hasL) shadedRuns = [false, true];
      else if (hasL && !hasR) shadedRuns = [true, false];
      else if (drawn[0] !== drawn[1]) shadedRuns = drawn;
      else shadedRuns = [false, false];
    } else if (circles.length === 2 && !hasL && !hasR) {
      shadedRuns = [false, true, false];
    } else {
      shadedRuns = runs.map(() => false);
    }
  }
  const shaded: Array<[number | null, number | null]> = [];
  shadedRuns.forEach((on, i) => {
    if (!on) return;
    shaded.push([i === 0 ? null : marks[i - 1].value, i === runs.length - 1 ? null : marks[i].value]);
  });
  // Every circle stands on a tick of its own.
  const ticks = tokens.map(({ value, label }) => ({ value, label }));
  for (const m of marks) {
    if (!ticks.some((t) => t.value === m.value)) ticks.push({ value: m.value, label: formatValue(m.value) });
  }
  ticks.sort((p, q) => p.value - q.value);
  return { ticks, marks, shaded };
}

function formatValue(v: number): string {
  const s = Number.isInteger(v) ? String(v) : String(+v.toFixed(3));
  return s.replace(/^-/, "−");
}

type Piece = { art: NumberLineArt; prefix?: string; prefixLength?: number; from: number; to: number } | { line: string; index: number };

/** "A)   -1   0   1   2": an option letter written on the label row. */
const OPTION_PREFIX = /^(\s*(?:\(?[A-Fa-f]\)|[A-Fa-f][.):])\s*)(\S.*)$/;
function labelRowOf(line: string): { prefix?: string; prefixLength?: number; row: string } | null {
  if (isNumberLineLabelRow(line)) return { row: line };
  const m = String(line ?? "").match(OPTION_PREFIX);
  return m && isNumberLineLabelRow(m[2]) ? { prefix: m[1].trim(), prefixLength: m[1].length, row: " ".repeat(m[1].length) + m[2] } : null;
}

/** Lines with every number line (label row above or below) read out. */
export function splitNumberLineArt(lines: string[]): Array<{ art: NumberLineArt } | { line: string }> {
  return pieces(lines).flatMap((p) => ("art" in p
    ? [...(p.prefix ? [{ line: p.prefix }] : []), { art: p.art }]
    : [{ line: p.line }]));
}

/** Where each number line sits in a list of lines (for the editor). */
export function findNumberLines(lines: string[]): Array<{ art: NumberLineArt; from: number; to: number; prefixLength?: number }> {
  return pieces(lines).flatMap((p) => ("art" in p ? [{ art: p.art, from: p.from, to: p.to, prefixLength: p.prefixLength }] : []));
}

function pieces(lines: string[]): Piece[] {
  const out: Piece[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (isNumberLineRay(lines[i])) {
      const next = i + 1 < lines.length ? labelRowOf(lines[i + 1]) : null;
      const below = next && !next.prefix ? parseNumberLineArt(lines[i], next.row) : null;
      if (below) { out.push({ art: below, from: i, to: i + 1 }); i++; continue; }
      const prev = out[out.length - 1];
      const above = prev && "line" in prev && prev.index === i - 1 ? labelRowOf(prev.line) : null;
      const art = above ? parseNumberLineArt(lines[i], above.row) : null;
      if (art) { out.pop(); out.push({ art, prefix: above!.prefix, prefixLength: above!.prefixLength, from: i - 1, to: i }); continue; }
    }
    out.push({ line: lines[i], index: i });
  }
  return out;
}

/** The standard monospace drawing: ray first, then the labels, each label
 *  centred under its own tick, one tick or circle per label. */
export function numberLineArtText(art: NumberLineArt): string {
  const width = Math.max(...art.ticks.map((t) => Array.from(t.label).length));
  const gap = Math.max(4, width + 2);
  const lead = 3;
  const cols = art.ticks.map((_, i) => lead + i * gap);
  const end = cols[cols.length - 1] + lead;
  const ray = Array.from({ length: end + 1 }, () => "─");
  const colOf = (v: number | null, side: "l" | "r") =>
    v == null ? (side === "l" ? 0 : end) : cols[art.ticks.findIndex((t) => t.value === v)];
  for (const [from, to] of art.shaded) {
    for (let c = colOf(from, "l"); c <= colOf(to, "r"); c++) ray[c] = "═";
  }
  for (const c of cols) ray[c] = "┼";
  for (const m of art.marks) ray[colOf(m.value, "l")] = m.closed ? "●" : "○";
  ray[0] = "←"; ray[end] = "→";
  const row = Array.from({ length: end + width + 1 }, () => " ");
  art.ticks.forEach((t, i) => {
    const label = Array.from(t.label);
    // The digits sit under the tick; a minus sign hangs to its left.
    const start = cols[i] - (label.length - 1) + (label[0] === "−" || label.length === 1 ? 0 : Math.floor((label.length - 1) / 2));
    label.forEach((ch, k) => { row[start + k] = ch; });
  });
  return `${ray.join("")}\n${row.join("").replace(/\s+$/, "")}`;
}

/** Rebuild every number line in a text to the standard drawing. */
export function canonicaliseNumberLines(text: string): string {
  const src = String(text ?? "");
  if (!src.split("\n").some(isNumberLineRay)) return src;
  return pieces(src.split("\n")).map((p) => ("art" in p
    ? `${p.prefix ? `${p.prefix}\n` : ""}${numberLineArtText(p.art)}`
    : p.line)).join("\n");
}

/** A fenced number line is rebuilt in place, fence removed, so the
 *  single-marker fence converter never sees a two-circle line. */
export function liftNumberLineFences(text: string): string {
  return String(text ?? "").replace(/```[a-zA-Z0-9]*[ \t]*\n([\s\S]*?)```/g, (whole, body: string) => {
    const inner = body.replace(/\n$/, "");
    return pieces(inner.split("\n")).some((p) => "art" in p) ? canonicaliseNumberLines(inner) : whole;
  });
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

/** One fixed-size SVG, so options A–D line up the same everywhere. */
export function numberLineArtSvg(art: NumberLineArt): string {
  const W = 320, y = 22, left = 14, right = W - 14, x0 = 52, x1 = W - 52;
  const vals = art.ticks.map((t) => t.value);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (lo === hi) { lo -= 1; hi += 1; }
  const toX = (v: number) => +(x0 + ((v - lo) / (hi - lo)) * (x1 - x0)).toFixed(3);
  const parts: string[] = [];
  const head = (x: number, dir: 1 | -1, w: number) =>
    `<polygon points="${x},${y} ${x - dir * 8},${y - w} ${x - dir * 8},${y + w}" fill="currentColor"/>`;
  // An open circle is hollow on any background (light page or dark board):
  // the lines stop at its rim instead of being painted over in white.
  const R = 5.5;
  const holes = art.marks.filter((m) => !m.closed).map((m) => toX(m.value));
  const segment = (a: number, b: number, attrs: string) => {
    let from = a;
    for (const h of holes.filter((h) => h >= a - 0.01 && h <= b + 0.01).sort((p, q) => p - q)) {
      if (h - R > from) parts.push(`<line ${attrs} x1="${from}" y1="${y}" x2="${h - R}" y2="${y}"/>`);
      from = Math.max(from, h + R);
    }
    if (b > from) parts.push(`<line ${attrs} x1="${from}" y1="${y}" x2="${b}" y2="${y}"/>`);
  };
  segment(left + 4, right - 4, `stroke="currentColor" stroke-width="1.5"`);
  parts.push(head(left, -1, 4), head(right, 1, 4));
  for (const [from, to] of art.shaded) {
    const a = from == null ? left + 6 : toX(from);
    const b = to == null ? right - 6 : toX(to);
    parts.push(`<line data-shade="1" x1="${a}" y1="${y}" x2="${b}" y2="${y}" stroke="none"/>`);
    segment(a, b, `stroke="currentColor" stroke-width="4"`);
    if (from == null) parts.push(head(left, -1, 6));
    if (to == null) parts.push(head(right, 1, 6));
  }
  for (const t of art.ticks) {
    const x = toX(t.value);
    const hollow = holes.some((h) => Math.abs(h - x) < 0.5);
    parts.push(`<line data-tick="${esc(t.label)}" x1="${x}" y1="${hollow ? y + R : y - 6}" x2="${x}" y2="${y + 8}" stroke="currentColor" stroke-width="1.4"/>`);
    parts.push(`<text data-tick-label="${esc(t.label)}" x="${x}" y="${y + 24}" text-anchor="middle" font-size="14" fill="currentColor">${esc(t.label)}</text>`);
  }
  for (const m of art.marks) {
    parts.push(`<circle data-mark="${m.closed ? "closed" : "open"}" cx="${toX(m.value)}" cy="${y}" r="5.5" stroke="currentColor" stroke-width="2" fill="${m.closed ? "currentColor" : "none"}"/>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} 54" width="${W}" height="54" style="max-width:100%;height:auto;display:block" role="img" aria-label="Number line">${parts.join("")}</svg>`;
}
