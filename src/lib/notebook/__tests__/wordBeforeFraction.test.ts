import { describe, expect, it } from "vitest";
import { rejoinDroppedPowers } from "../exponentForm";

describe("a word before a fraction is prose, not a power base", () => {
  it("keeps 'Simplify \\frac{3}{6} + \\frac{1}{4}' as text then fractions", () => {
    expect(rejoinDroppedPowers("Simplify \\frac{3}{6} + \\frac{1}{4}")).toBe("Simplify \\frac{3}{6} + \\frac{1}{4}");
    expect(rejoinDroppedPowers("Find \\frac{2}{3} of 12")).toBe("Find \\frac{2}{3} of 12");
  });
  it("still restores a dropped power on a single variable or a number", () => {
    expect(rejoinDroppedPowers("x \\frac{3}{4}")).toBe("x^{\\frac{3}{4}}");
    expect(rejoinDroppedPowers("50 \\frac{3}{2}")).toBe("50^{\\frac{3}{2}}");
    expect(rejoinDroppedPowers("2 x \\frac{1}{2}")).toBe("2 x^{\\frac{1}{2}}");
  });
});
