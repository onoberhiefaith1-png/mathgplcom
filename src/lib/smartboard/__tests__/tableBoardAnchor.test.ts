import { describe, expect, it } from "vitest";
import { tableBoardAnchorRow } from "@/lib/smartboard/tableBoardAnchor";

describe("tableBoardAnchorRow", () => {
  it("puts a table-only question at the top of the working band", () => {
    expect(tableBoardAnchorRow(0, [])).toBe(0);
    expect(tableBoardAnchorRow(4, [])).toBe(4);
  });

  it("sits on the first row beneath write-up or solution text in the band", () => {
    expect(tableBoardAnchorRow(4, [4, 5])).toBe(6);
    expect(tableBoardAnchorRow(0, [0, 1, 2])).toBe(3);
  });

  it("ignores write-up rows that belong to an earlier band", () => {
    expect(tableBoardAnchorRow(8, [1, 2, 3])).toBe(8);
  });
});
