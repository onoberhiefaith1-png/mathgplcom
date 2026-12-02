import { describe, expect, it } from "vitest";
import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { flattenAtoms, parseNodes, reconstructAtomIds } from "@/lib/floating/atoms";
import { applySelection, type Chip } from "@/lib/floating/highlightEngine";
import { chipsForAuthoredLine } from "@/lib/lessonnotes/authoredFloatingLines";
import { renderMathInline } from "@/lib/notebook/mathRender";
import { assertDisplaySafe } from "@/lib/notebook/mathDisplayGate";
import { insertMirroredRow } from "@/lib/smartboard/insertMirroredRow";
import { joinChipsForMirror, mirrorLessonNoteRow } from "@/lib/smartboard/mirrorFromLessonNote";
import { equationsMatch, rowToAscii } from "@/lib/smartboard/rowAscii";
import { provesEquivalent, remainingAtoms, writeRouteAt } from "@/lib/predictive/predictiveLine";
import type { Cursor, Row } from "@/lib/smartboard/mathTree";

import { removeRedundantGeneratedPower } from "@/lib/lessonnotes/floatingCompile";
import {
  detectStructures,
  expandTransitionLine,
  extractTermsFromAscii,
  hasEmptyPowerSlot,
  sanitizeFillers,
} from "@/lib/smartboard/floatingExtractor";

const equation = "9^{x−1}=27";
const write = (tokens: string[]) => {
  let result: { root: Row; cursor: Cursor } = { root: [], cursor: { path: [], index: 0 } };
  for (const token of tokens) {
    const mirrored = mirrorLessonNoteRow(token);
    expect(mirrored.ok).toBe(true);
    result = insertMirroredRow(result.root, result.cursor, mirrored.row);
  }
  return result.root;
};

describe("Floating Number exponent structure", () => {
  it("preserves the exponent through Apply, JSON save, previews and Smart Board writing", () => {
    const tree = parseNodes(equation, "power");
    const atoms = flattenAtoms(tree);
    expect(atoms.map((atom) => atom.value)).toEqual(["9", "x", "−", "1", "=", "27"]);
    let chips: Chip[] = [];
    for (const atom of atoms) chips = applySelection(tree, atoms, chips, new Set([atom.id]), [atom.id]);
    const saved = JSON.parse(JSON.stringify(chips.map((chip) => chip.value))) as string[];
    expect(saved).toEqual(["9", "^{x}", "^{−}", "^{1}", "=", "27"]);
    expect(reconstructAtomIds(atoms, saved)).toEqual(atoms.map((atom) => [atom.id]));
    expect(reconstructAtomIds(atoms, ["^{1}", "9", "^{x}"])).toEqual([[atoms[3].id], [atoms[0].id], [atoms[1].id]]);
    expect(chipsForAuthoredLine({ equation, fillers: saved })).toEqual(saved);
    for (const chip of saved.slice(1, 4)) {
      const html = renderToStaticMarkup(createElement(Fragment, null, renderMathInline(assertDisplaySafe(chip).cleaned)));
      expect(html).toContain('data-math-kind="superscript"');
      expect(html).not.toContain("□");
    }

    const correct = rowToAscii(write(saved));
    expect(correct).toBe("(9)^(x−1)=27");
    expect(provesEquivalent(equation, correct)).toBe(true);
    expect(equationsMatch(equation, "9^x−1=27")).toBe(false);
    const alternateBase = rowToAscii(write(["9", "=", "27", ...saved.slice(1, 4)]));
    expect(alternateBase).toBe("9=(27)^(x−1)");
    expect(provesEquivalent(equation, alternateBase)).toBe(false);
    expect(rowToAscii(write(["9", "^{x}", "=", "27", "^{−}", "^{1}"]))).toBe("(9)^(x)=(27)^(−1)");
    expect(mirrorLessonNoteRow(joinChipsForMirror(saved)).signature.replace(/\s/g, "")).toBe("9^(x−1)=27");
    const partial = "(9)^(x)";
    expect(remainingAtoms(saved, partial)).toEqual(["^{−}", "^{1}", "=", "27"]);
    expect(provesEquivalent(equation, writeRouteAt(partial, partial.length, ["^{−}", "^{1}", "=", "27"]))).toBe(true);
  });

  it("groups selected exponent parts without moving them to the baseline", () => {
    const tree = parseNodes(equation, "power");
    const atoms = flattenAtoms(tree);
    const selected = new Set(atoms.slice(1, 4).map((atom) => atom.id));
    expect(applySelection(tree, atoms, [], selected).map((chip) => chip.value)).toEqual(["^{x−1}"]);
    expect(applySelection(tree, atoms, [], new Set([...selected, atoms[0].id])).map((chip) => chip.value)).toEqual(["9^{x−1}"]);
  });

  it("generates a plain base and retains separate raised expression terms", () => {
    const tokens = extractTermsFromAscii(equation).map((term) => term.ascii);
    expect(tokens).toEqual(["9", "^{x}", "^{-1}", "=", "27"]);
    expect(sanitizeFillers(tokens).fillers).toEqual(tokens);
    expect(chipsForAuthoredLine({ equation })).toEqual(tokens);
  });

  it("keeps completed squares inside their values without a second power shell", () => {
    expect(sanitizeFillers(["(-3)^{2}", "4²"])) .toEqual({
      fillers: ["(-3)²", "4²"],
      structures: [],
    });
    expect(detectStructures("(-3)^{2} + 4²")).toEqual(["bracket"]);
  });

  it("does not break a newly completed square into base, exponent and power shell", () => {
    expect(expandTransitionLine(["4"], ["4²"])).toEqual({
      fillers: ["4²"],
      structures: [],
    });
  });

  it("preserves a true empty exponent slot as a power structure", () => {
    expect(hasEmptyPowerSlot("4^{□}")).toBe(true);
    expect(detectStructures("4^{□}")).toContain("power");
    expect(sanitizeFillers(["4^{□}"]).structures).toContain("power");
  });

  it("repairs only unedited generated lines that saved a redundant shell", () => {
    const generated = {
      lineId: "line-1",
      equation: "(-3)²",
      fillers: ["(-3)²"],
      containers: ["bracket", "power"] as const,
      containersSelected: [true, false],
      arrangement: [0],
    };
    const repaired = removeRedundantGeneratedPower({
      ...generated,
      containers: [...generated.containers],
    });
    expect(repaired.containers).toEqual(["bracket"]);
    expect(repaired.containersSelected).toEqual([true]);

    const teacherOwned = removeRedundantGeneratedPower({
      ...generated,
      containers: [...generated.containers],
      editedByTeacher: true,
    });
    expect(teacherOwned.containers).toEqual(["bracket", "power"]);
  });
});