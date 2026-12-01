// Text number lines ("←────○═══════●────→" with a label row such as
// "−2   3" under it) are drawn as a real number line: each label centred
// under its own tick, open/closed circles on the endpoints and the shaded
// part (with its arrow) matching the drawing. The text itself is never
// changed, so saved notes render correctly without being regenerated.

export type NumberLineTick = { value: number; label: string };
export type NumberLineMark = { value: number; closed: boolean };
export type NumberLineArt = {
  ticks: NumberLineTick[];
  marks: NumberLineMark[];
  /** Shaded runs; null means the run continues to that arrow. */
  shaded: Array<[number | null, number | null]>;
};

const CIRCLE = /[○●◯⬤]/;
const SHADE = /[═━▬]/;

/** The arrow line of a text number line. */
export function isNumberLineRay(line: string): boolean {
  return /[←→]/.test(line) && /[─═━○●]/.test(line);
}

/** A row holding only the numbers written under a number line. */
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

/** Read a ray plus its label row; null when the drawing is ambiguous. */
export function parseNumberLineArt(ray: string, labelRow: string): NumberLineArt | null {
  if (!isNumberLineRay(ray) || !isNumberLineLabelRow(labelRow)) return null;
  const chars = Array.from(ray.replace(/\u00a0/g, " "));
  const tokens = labelTokens(labelRow);
  if (!tokens.length) return null;
  for (let i = 1; i < tokens.length; i++) if (tokens[i].value <= tokens[i - 1].value) return null;
  const circles = chars.map((ch, i) => (CIRCLE.test(ch) ? i : -1)).filter((i) => i >= 0);
  let values: number[];
  if (circles.length === tokens.length) {
    values = tokens.map((t) => t.value);
  } else if (circles.length < tokens.length && circles.length > 0) {
    // More labels than circles: the circle sits over the label in its
    // column; when the row's spacing was collapsed, at the same fraction
    // of the way along the line.
    const spaced = / {2,}/.test(labelRow.replace(/\u00a0/g, " ").trim());
    const ends = chars.map((ch, i) => (/[←→─═━○●◯⬤]/.test(ch) ? i : -1)).filter((i) => i >= 0);
    const start = ends[0] ?? 0, span = Math.max(1, (ends[ends.length - 1] ?? 1) - start);
    values = circles.map((c) => spaced
      ? tokens.reduce((best, t) => Math.abs(t.col - c) < Math.abs(best.col - c) ? t : best).value
      : tokens[Math.round(((c - start) / span) * (tokens.length - 1))].value);
    for (let i = 1; i < values.length; i++) if (values[i] <= values[i - 1]) return null;
  } else {
    return null;
  }
  const marks = circles.map((c, i) => ({ value: values[i], closed: /[●⬤]/.test(chars[c]) }));
  // Runs between the arrow ends and the circles are shaded when drawn with ═.
  const cuts = [-1, ...circles, chars.length];
  const shaded: Array<[number | null, number | null]> = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const run = chars.slice(cuts[i] + 1, cuts[i + 1]);
    const heavy = run.filter((ch) => SHADE.test(ch)).length;
    const line = run.filter((ch) => /[─═━]/.test(ch)).length;
    if (!heavy || heavy * 2 < line) continue;
    const from = i === 0 ? null : marks[i - 1].value;
    const to = i === cuts.length - 2 ? null : marks[i].value;
    shaded.push([from, to]);
  }
  return { ticks: tokens.map(({ value, label }) => ({ value, label })), marks, shaded };
}

/** Text lines with any number lines read out of them, in order. */
export function splitNumberLineArt(lines: string[]): Array<{ art: NumberLineArt } | { line: string }> {
  const out: Array<{ art: NumberLineArt } | { line: string }> = [];
  for (let i = 0; i < lines.length; i++) {
    const art = i + 1 < lines.length ? parseNumberLineArt(lines[i], lines[i + 1]) : null;
    if (art) { out.push({ art }); i++; continue; }
    out.push({ line: lines[i] });
  }
  return out;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

/** One fixed-size SVG, so options A–D line up the same everywhere. */
export function numberLineArtSvg(art: NumberLineArt): string {
  const W = 320, y = 22, left = 14, right = W - 14, x0 = 52, x1 = W - 52;
  const vals = art.ticks.map((t) => t.value);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (lo === hi) { lo -= 1; hi += 1; }
  const toX = (v: number) => x0 + ((v - lo) / (hi - lo)) * (x1 - x0);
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
