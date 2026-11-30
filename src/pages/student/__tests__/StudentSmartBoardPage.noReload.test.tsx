import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, useEffect } from "react";
import { setupDom } from "@/test/domRender";

// A class with students: the teacher's board writes the class row about once a
// second, presence and sync traffic keep arriving, and some reads time out.
// The student's board must stay mounted the whole time.
const h = vi.hoisted(() => ({
  mounts: 0,
  unmounts: 0,
  handlers: [] as Array<{ table: string; cb: (p: unknown) => void }>,
  onJoined: [] as Array<() => void>,
  failNext: new Set<string>(),
  reads: [] as string[],
  row: { notebook_id: "nb-1", state_json: { v: 1, beatCursor: 0 } } as Record<string, unknown>,
}));

vi.mock("@/integrations/supabase/client", () => {
  const rows: Record<string, () => unknown> = {
    classes: () => ({ name: "ssq", smartboard_visibility: "student_access_enabled", owner_id: "teacher" }),
    class_smartboard_state: () => h.row,
    notebooks: () => ({ id: "nb-1" }),
    class_members: () => ({ class_id: "class-1" }),
  };
  const query = (table: string) => {
    const q: any = {
      select: () => q, eq: () => q, maybeSingle: () => q, single: () => q,
      then: (res: any, rej: any) => {
        h.reads.push(table);
        if (h.failNext.has(table)) {
          h.failNext.delete(table);
          return Promise.resolve({ data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } }).then(res, rej);
        }
        return Promise.resolve({ data: rows[table]?.() ?? null, error: null }).then(res, rej);
      },
    };
    return q;
  };
  return {
    supabase: {
      from: query,
      auth: { getUser: async () => ({ data: { user: { id: "student-a" } } }) },
    },
  };
});
vi.mock("@/lib/router-compat", () => ({
  useParams: () => ({ classId: "class-1" }),
  // A new function every render, like a router that changes identity per update.
  useNavigate: () => () => {},
  Link: ({ children }: { children: unknown }) => <a>{children as never}</a>,
}));
vi.mock("@/lib/stability/useLiveChannel", () => ({
  useLiveChannel: ({ build, onJoined, enabled }: any) => {
    useEffect(() => {
      if (!enabled) return;
      const channel: any = { on: (_t: string, f: { table: string }, cb: (p: unknown) => void) => { h.handlers.push({ table: f.table, cb }); return channel; } };
      build(channel);
      h.onJoined.push(onJoined);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [enabled]);
  },
}));
vi.mock("@/lib/stability/usePolling", () => ({ usePolling: () => {} }));
vi.mock("@/components/smartboard/ClassroomAudio", () => ({ ClassroomAudio: () => null }));
vi.mock("@/components/smartboard/ClassroomAcademiaStage", () => ({ ClassroomAcademiaHost: () => <div data-testid="academia" /> }));
vi.mock("@/components/smartboard/PresentationView", () => ({
  default: ({ notebookId }: { notebookId: string }) => {
    useEffect(() => { h.mounts += 1; return () => { h.unmounts += 1; }; }, []);
    return <div data-testid="board">{notebookId}</div>;
  },
}));

let dom: ReturnType<typeof setupDom>;
const pause = (ms = 30) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const fire = async (table: string, payload: unknown = { new: h.row }) => {
  for (const x of h.handlers.filter((x) => x.table === table)) await act(async () => x.cb(payload));
};

describe("student class SmartBoard never reloads itself", () => {
  beforeEach(() => {
    Object.assign(h, { mounts: 0, unmounts: 0, handlers: [], onJoined: [], reads: [] });
    h.failNext.clear();
    h.row = { notebook_id: "nb-1", state_json: { v: 1, beatCursor: 0 } };
    dom = setupDom();
  });
  afterEach(async () => { await dom.cleanup(); });

  it("keeps one board through row writes, rejoins and timed-out reads", async () => {
    const Page = (await import("../StudentSmartBoardPage")).default;
    await dom.render(<Page />);
    await pause(60);
    expect(document.querySelector('[data-testid="board"]')?.textContent).toBe("nb-1");
    expect(h.mounts).toBe(1);

    let seenLoading = false;
    const observer = new window.MutationObserver(() => {
      if (/Loading SmartBoard/.test(document.body.textContent ?? "")) seenLoading = true;
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });

    const readsBefore = h.reads.length;
    for (let i = 1; i <= 30; i++) {
      // Teacher's board writes: Next, floating numbers…
      h.row = { notebook_id: "nb-1", state_json: { v: 1, beatCursor: i % 5, floating: { lineIdx: i } } };
      await fire("class_smartboard_state");
      if (i % 5 === 0) {
        // Rejoin after a socket blip, with the database timing out.
        h.failNext.add("class_smartboard_state");
        h.failNext.add("notebooks");
        for (const j of h.onJoined) await act(async () => j());
        await pause(10);
      }
      if (i % 7 === 0) { await fire("classes", {}); await pause(300); }
      // Re-render as a presence/sync update would.
      await dom.render(<Page />);
    }
    await pause(400);
    observer.disconnect();

    expect(seenLoading, "never back to 'Loading SmartBoard…'").toBe(false);
    expect(h.mounts, "the board mounted once").toBe(1);
    expect(h.unmounts).toBe(0);
    expect(document.querySelector('[data-testid="board"]')?.textContent).toBe("nb-1");
    // Row writes that keep the lesson do not trigger reads at all.
    const rowWriteReads = h.reads.slice(readsBefore).length;
    expect(rowWriteReads).toBeLessThan(30);
  });

  it("still switches when the teacher opens another lesson", async () => {
    const Page = (await import("../StudentSmartBoardPage")).default;
    await dom.render(<Page />);
    await pause(60);
    h.row = { notebook_id: "nb-2", state_json: null };
    await fire("class_smartboard_state");
    await pause(400);
    expect(document.querySelector('[data-testid="board"]')?.textContent).toBe("nb-2");
  });
});
