import { act } from "react";
import { expect, it, vi } from "vitest";
import { setupDom } from "@/test/domRender";
import { buildPolynomialGame, editPolynomialTerm, INITIAL_POLYNOMIAL_OPERANDS, polynomialMarks, polynomialTiles } from "@/lib/mathLab/polynomialDivisionGame";

vi.mock("@/lib/router-compat", () => ({
  Link: ({ to, children, ...props }: { to: string; children: React.ReactNode }) => <a href={to} {...props}>{children}</a>,
}));

it("rebuilds exact working and tile groups through zero, absent terms, and fractional division", () => {
  const initial = INITIAL_POLYNOMIAL_OPERANDS;
  const baseline = buildPolynomialGame(initial, "s")!;
  expect([baseline.quotient, baseline.remainder]).toEqual(["2s^{2}+s+6", "5"]);
  expect(polynomialTiles(baseline, {}, "0:2", "row").map((tile) => tile.value)).toEqual(["+s", "2s^{2}", "+6"]);
  expect(polynomialTiles(baseline, {}, "0:2", "column").map((tile) => tile.value)).toEqual(["2s^{3}", "2s^{2}"]);
  expect(polynomialMarks(baseline, {})).toBe(0);

  const zero = editPolynomialTerm(initial, "dividend", 3, 0);
  const pending = buildPolynomialGame(zero, "s")!;
  expect(pending.dividend).toContain("0s^{3}");
  expect(pending.group.grid.cells[1]).toContain("0s^{3}");
  expect(pending.quotient).toBe("-3s-2");
  expect(pending.remainder).toBe("-11");
  const removed = editPolynomialTerm(zero, "dividend", 3, null);
  expect(buildPolynomialGame(removed, "s")?.dividend).not.toContain("s^{3}");
  const quartic = editPolynomialTerm(removed, "dividend", 4, 1);
  const quadraticDivisor = editPolynomialTerm(quartic, "divisor", 2, 2);
  expect(buildPolynomialGame(quadraticDivisor, "x")?.quotient.startsWith("\\frac{1}{2}x^{2}")).toBe(true);

  const divisor = editPolynomialTerm(initial, "divisor", 0, null);
  expect(editPolynomialTerm(divisor, "divisor", 1, null)).toBe(divisor);
  expect(editPolynomialTerm(divisor, "divisor", 1, 0)).toBe(divisor);
  expect(editPolynomialTerm(initial, "dividend", 0, -10)).toBe(initial);
  expect(editPolynomialTerm(initial, "dividend", 5, 1)).toBe(initial);
  const short = buildPolynomialGame({ ...quadraticDivisor, dividend: [3, null, null, null, null] }, "s")!;
  expect([short.quotient, short.remainder]).toEqual(["0", "3"]);
  expect(short.cells).toHaveLength(2);
});

it("opens the topic from Games and fills the real board through marks, folding, and the Vault", async () => {
  const dom = setupDom();
  const open = vi.fn();
  const button = (label: string) => Array.from(dom.host.querySelectorAll("button")).find(
    (element) => element.getAttribute("aria-label") === label || element.textContent?.trim() === label,
  )!;
  const slot = (key: string) => dom.host.querySelector<HTMLButtonElement>(`[data-sb-cell="${key}"] button`)!;
  const tile = (value: string) => Array.from(dom.host.querySelectorAll<HTMLButtonElement>("[data-floating-chip-tile]")).find(
    (element) => element.title === value,
  )!;
  const click = async (el: HTMLElement) => {
    expect(el).toBeTruthy();
    await act(async () => el.click());
  };

  try {
    const { default: CurriculumGamesPanel } = await import("@/components/graphApp/CurriculumGamesPanel");
    await dom.render(<CurriculumGamesPanel onClose={() => {}} onOpenPolynomialDivision={open} />);
    await click(button("Polynomial Long Division"));
    expect(open).toHaveBeenCalledTimes(1);
    const { default: PolynomialDivisionGame } = await import("@/components/graphApp/PolynomialDivisionGame");
    await dom.render(<PolynomialDivisionGame onBack={() => {}} />);
    const layout = buildPolynomialGame(INITIAL_POLYNOMIAL_OPERANDS, "s")!;
    expect(dom.host.textContent).toContain("0 / 7 marks");
    expect(slot("0:2").textContent?.trim()).toBe("");
    await click(slot("0:2"));
    const summary = dom.host.querySelector("summary")!;
    await click(summary);
    expect(dom.host.querySelector("details")?.open).toBe(false);
    await click(tile("+s"));
    expect(dom.host.textContent).toContain("Try another");
    expect(slot("0:2").textContent?.trim()).toBe("");
    await click(button("Game"));
    for (const cell of layout.cells) {
      await click(slot(cell.key));
      await click(tile(cell.value));
    }
    expect(dom.host.textContent).toContain("7 / 7 marks · Correct");
    await click(button("Open Vault"));
    expect(dom.host.textContent).toContain("Remainder 5");
    await click(summary);
    await click(button("Decrease dividend coefficient"));
    await click(button("Decrease dividend coefficient"));
    expect(button("dividend s³ coefficient 0")).toBeTruthy();
    expect(dom.host.querySelector('[data-sb-filled="1"][data-sb-locked="0"]')).toBeNull();
    expect(dom.host.textContent).not.toContain("marks · Correct");
    await click(button("Decrease dividend coefficient"));
    expect(button("dividend s³ coefficient -1")).toBeTruthy();
  } finally {
    await dom.cleanup();
  }
});
