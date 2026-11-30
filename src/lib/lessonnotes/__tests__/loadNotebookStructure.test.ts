import { describe, expect, it } from "vitest";
import { loadNotebookStructureRows, NotebookStructureError, SECTION_ID_CHUNK } from "../loadNotebookStructure";

type Call = { table: string; select?: string; eq?: [string, string]; in?: [string, string[]] };

function fakeClient(tables: Record<string, Record<string, unknown>[]>, fail: Record<string, { code: string; message: string; times?: number }> = {}) {
  const calls: Call[] = [];
  const client = {
    from(table: string) {
      const call: Call = { table };
      calls.push(call);
      const q: any = {
        select(c: string) { call.select = c; return q; },
        eq(c: string, v: string) { call.eq = [c, v]; return q; },
        in(c: string, v: string[]) { call.in = [c, v]; return q; },
        order() { return q; },
        then(resolve: (r: unknown) => void, reject: (e: unknown) => void) {
          const f = fail[table];
          if (f && (f.times ?? Infinity) > 0) {
            if (f.times !== undefined) f.times -= 1;
            return Promise.resolve({ data: null, error: { code: f.code, message: f.message } }).then(resolve, reject);
          }
          let rows = tables[table] ?? [];
          if (call.eq) rows = rows.filter((r) => r[call.eq![0]] === call.eq![1]);
          if (call.in) rows = rows.filter((r) => call.in![1].includes(String(r[call.in![0]])));
          return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
        },
      };
      return q;
    },
  };
  return { client, calls };
}

const data = {
  notebook_sections: [
    { id: "s1", notebook_id: "nb", order_index: 0 },
    { id: "s2", notebook_id: "nb", order_index: 1 },
    { id: "x", notebook_id: "other", order_index: 0 },
  ],
  notebook_subsections: [
    { id: "q1", section_id: "s1", order_index: 0 },
    { id: "q2", section_id: "s2", order_index: 0 },
    { id: "qx", section_id: "x", order_index: 0 },
  ],
  notebook_blocks: [
    { id: "b1", section_id: "s1", subsection_id: "q1", order_index: 0 },
    { id: "bx", section_id: "x", subsection_id: "qx", order_index: 0 },
  ],
};

describe("loadNotebookStructureRows", () => {
  it("reads question rows and blocks by this note's section ids — never through an RLS-defeating join filter", async () => {
    const { client, calls } = fakeClient(structuredClone(data));
    const rows = await loadNotebookStructureRows(client, "nb");
    expect(rows.sections.map((r) => r.id)).toEqual(["s1", "s2"]);
    expect(rows.subsections.map((r) => r.id)).toEqual(["q1", "q2"]);
    expect(rows.blocks.map((r) => r.id)).toEqual(["b1"]);
    for (const c of calls) expect(c.select ?? "").not.toMatch(/!inner/);
    const child = calls.filter((c) => c.table !== "notebook_sections");
    expect(child.every((c) => c.in?.[0] === "section_id" && c.in[1].join() === "s1,s2")).toBe(true);
  });

  it("splits very long notes into bounded requests", async () => {
    const many = Array.from({ length: SECTION_ID_CHUNK + 5 }, (_, i) => ({ id: `s${i}`, notebook_id: "nb", order_index: i }));
    const { client, calls } = fakeClient({ notebook_sections: many, notebook_subsections: [], notebook_blocks: [] });
    await loadNotebookStructureRows(client, "nb");
    expect(calls.filter((c) => c.table === "notebook_blocks")).toHaveLength(2);
  });

  it("retries a statement timeout and then succeeds", async () => {
    const { client } = fakeClient(structuredClone(data), { notebook_blocks: { code: "57014", message: "canceling statement due to statement timeout", times: 1 } });
    const rows = await loadNotebookStructureRows(client, "nb");
    expect(rows.blocks).toHaveLength(1);
  });

  it("reports a persistent failure instead of returning an empty lesson", async () => {
    const { client } = fakeClient(structuredClone(data), { notebook_subsections: { code: "57014", message: "canceling statement due to statement timeout" } });
    await expect(loadNotebookStructureRows(client, "nb")).rejects.toBeInstanceOf(NotebookStructureError);
  });

  it("skips child queries when the note has no sections", async () => {
    const { client, calls } = fakeClient({ notebook_sections: [] });
    const rows = await loadNotebookStructureRows(client, "nb");
    expect(rows).toEqual({ sections: [], subsections: [], blocks: [] });
    expect(calls).toHaveLength(1);
  });
});
