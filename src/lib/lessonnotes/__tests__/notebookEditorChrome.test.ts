import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/** The lesson-note editor chrome must follow the app theme, not a hard-coded night purple. */
describe("NotebookEditorPage chrome (NB-16)", () => {
  const src = readFileSync(resolve(__dirname, "../../../pages/NotebookEditorPage.tsx"), "utf8");

  it("does not hard-code the dark purple page or header background", () => {
    expect(src).not.toMatch(/#15132a/);
    expect(src).not.toMatch(/rgba\(\s*21\s*,\s*19\s*,\s*42/);
  });

  it("uses theme background tokens for the page and the top toolbar", () => {
    expect(src).toMatch(/<main className="[^"]*\bbg-background\b/);
    expect(src).toMatch(/<header[\s\S]*?className="[^"]*\bbg-background\/85\b/);
  });
});
