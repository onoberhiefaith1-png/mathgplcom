// A realistic 50-question multiple-choice upload, written the way teachers
// paste it into AI Edit: a numbered stem, four options, a declared answer and
// a worked solution under it. Some questions use other common styles
// ("Question 7", "(A)", "A)", "Correct Answer: B. 12", "Answer: C",
// inline maths, fractions, powers, True/False).
const LETTERS = ["A", "B", "C", "D"] as const;

export interface Ai50Question { n: number; stem: string; options: string[]; answer: (typeof LETTERS)[number]; working: string[] }

export function aiEdit50Questions(): Ai50Question[] {
  const out: Ai50Question[] = [];
  for (let n = 1; n <= 50; n++) {
    const a = n + 2, b = 3 * n;
    const kind = n % 5;
    let stem: string, right: string, wrong: string[], working: string[];
    if (kind === 0) {
      stem = `Solve for x: ${a}x + ${b} = ${a * 4 + b}`;
      right = "4"; wrong = ["3", "5", `${a}`];
      working = [`${a}x = ${a * 4 + b} - ${b}`, `${a}x = ${a * 4}`, `x = ${a * 4}/${a}`, "x = 4"];
    } else if (kind === 1) {
      stem = `Simplify ${a}/${a * 2} + 1/4`;
      right = "3/4"; wrong = ["1/2", "2/3", "5/4"];
      working = [`${a}/${a * 2} = 1/2`, "1/2 + 1/4 = 2/4 + 1/4", "= 3/4"];
    } else if (kind === 2) {
      stem = `Evaluate 2^${(n % 4) + 2} × 2`;
      const v = 2 ** ((n % 4) + 3);
      right = `${v}`; wrong = [`${v / 2}`, `${v * 2}`, `${v + 2}`];
      working = [`2^${(n % 4) + 2} × 2 = 2^${(n % 4) + 3}`, `= ${v}`];
    } else if (kind === 3) {
      stem = `Find the perimeter of a rectangle ${a} cm long and ${n} cm wide.`;
      right = `${2 * (a + n)} cm`; wrong = [`${a + n} cm`, `${a * n} cm`, `${2 * a + n} cm`];
      working = [`P = 2(l + w)`, `P = 2(${a} + ${n})`, `P = ${2 * (a + n)} cm`];
    } else {
      stem = `What is ${b}% of ${a * 100}?`;
      right = `${b * a}`; wrong = [`${b * a * 10}`, `${b + a}`, `${a * 100 - b}`];
      working = [`${b}/100 × ${a * 100}`, `= ${b} × ${a}`, `= ${b * a}`];
    }
    const at = n % 4;
    const options = [...wrong];
    options.splice(at, 0, right);
    out.push({ n, stem, options: options.slice(0, 4), answer: LETTERS[at], working });
  }
  return out;
}

/** The pasted text, in varied but supported teacher styles. */
export function aiEdit50Source(): string {
  return aiEdit50Questions().map((q) => {
    const style = q.n % 7;
    const head = style === 3 ? `Question ${q.n}\n${q.stem}` : `${q.n}. ${q.stem}`;
    const opts = q.options.map((o, i) => style === 4 ? `(${LETTERS[i]}) ${o}` : style === 5 ? `${LETTERS[i]}) ${o}` : `${LETTERS[i]}. ${o}`);
    const ans = style === 6 ? `Answer: ${q.answer}` : style === 2 ? `Correct Answer: ${q.answer}. ${q.options[LETTERS.indexOf(q.answer)]}` : `Correct Answer: ${q.answer}`;
    return [head, "", ...opts, "", ans, "", "Solution", ...q.working].join("\n");
  }).join("\n\n");
}
