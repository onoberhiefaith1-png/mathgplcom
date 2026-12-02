// PROSE vs MATH — one law, one implementation.
//
// A teaching NOTE is prose. Prose is allowed to quote mathematics
// ("Compare with ax² + bx + c = 0:", "Substitute x = 2"), and must survive
// verbatim. A line is math ONLY when it carries no real words: a bare
// equation, a numeric tail, a symbol run.
//
// Function names, units and operator words are NOT words for this purpose —
// "x = 2 sin θ" is still mathematics.

const MATH_WORDS = new Set([
  "sin", "cos", "tan", "cot", "sec", "csc", "sinh", "cosh", "tanh",
  "arcsin", "arccos", "arctan", "log", "ln", "lg", "exp", "lim", "sqrt",
  "max", "min", "det", "mod", "gcd", "lcm", "cm", "mm", "km", "kg", "ms",
  "deg", "rad", "cm2", "cm3", "x", "y", "z", "n", "e", "i", "pi",
]);

/** True when the line contains at least one ordinary English word. */
export const hasProseWord = (line: string): boolean => {
  const words = String(line ?? "").toLowerCase().match(/[a-z]{2,}/g) ?? [];
  return words.some((w) => !MATH_WORDS.has(w));
};

/** True when the line is pure mathematics and must never be stored as a note. */
export const looksLikeMathOnly = (line: string): boolean => {
  const s = String(line ?? "").trim();
  if (!s) return false;
  if (hasProseWord(s)) return false;
  if (/[=+\-−×÷/^]/.test(s)) return true;
  if (/^[\d\s.,()πθ]+$/.test(s)) return true;
  return false;
};

/** A worked calculation may use quantity names such as "cost price" as operands. */
export function looksLikeWorkedSolutionRow(line: string): boolean {
  if (looksLikeMathOnly(line)) return true;
  const text = line.trim().replace(/^(?:∴\s*|(?:therefore|hence|thus|so)\b[,:]?\s*)/i, "");
  if (/^(?:=|≈|≃|≤|≥)\s*\S/.test(text)) return true;

  // An instruction can quote an equality and still be a useful teaching note.
  if (/^(?:add|subtract|multiply|divide|compare|substitute|let|find|show|use|take|put|set|recall|remember|check|verify|write|rewrite|note|since|when|if|for|where|given|we|you)\b/i.test(text)) return false;
  const relation = /^([\p{L}][\p{L}\p{M}\d '’()-]{0,48})\s*(?:=|≈|≃|≤|≥)\s*(.+)$/u.exec(text);
  if (relation) {
    const lhs = relation[1].trim();
    const rhs = relation[2];
    return lhs.split(/\s+/).length <= 5 && /^(?:\p{Sc}\s*|[-+−]\s*)*[\d.(]|^\\(?:d?frac|sqrt)\b|[×÷%]/u.test(rhs);
  }

  return text !== line.trim() && /\b(?:is|was)\s+\p{Sc}\s*\d/u.test(text);
}
