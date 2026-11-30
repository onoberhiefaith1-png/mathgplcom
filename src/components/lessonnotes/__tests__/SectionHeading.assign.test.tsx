import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { setupDom } from "@/test/domRender";

vi.mock("@/integrations/supabase/client", () => {
  const q: any = new Proxy(() => q, { get: (_, k) => (k === "then" ? (r: any) => Promise.resolve({ data: [], error: null }).then(r) : () => q), apply: () => q });
  return { supabase: { from: () => q, rpc: () => q, auth: { getUser: async () => ({ data: { user: null } }), getSession: async () => ({ data: { session: null } }) } } };
});
vi.mock("@/lib/router-compat", () => ({
  useParams: () => ({ id: "nb-1" }),
  useNavigate: () => vi.fn(),
  useLocation: () => ({ pathname: "/lesson-notes/nb-1" }),
  useSearchParams: () => [new URLSearchParams()],
}));
vi.mock("../AssignDialog", () => ({ AssignDialog: () => <div data-testid="assign-dialog" /> }));

const heading = (text: string, level = 2) => ({ type: "heading", attrs: { level }, content: [{ type: "text", text }] });
const p = (...rows: string[]) => ({ type: "paragraph", content: rows.flatMap((text, i) =>
  [...(i ? [{ type: "hardBreak" }] : []), { type: "text", text }]) });

let dom: ReturnType<typeof setupDom>;
let live: { destroy: () => void } | null = null;
async function mount(content: unknown[]) {
  dom = setupDom();
  const memory = new Map<string, string>();
  const storage = { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => { memory.set(k, String(v)); },
    removeItem: (k: string) => { memory.delete(k); }, clear: () => memory.clear(), key: () => null, length: 0 };
  Object.defineProperty(window, "localStorage", { value: storage, configurable: true });
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("innerHeight", 900);
  vi.stubGlobal("innerWidth", 1200);
  (HTMLElement.prototype as any).scrollIntoView = vi.fn();
  (document as any).elementFromPoint = () => null;
  const { useEditor, EditorContent } = await import("@tiptap/react");
  const StarterKit = (await import("@tiptap/starter-kit")).default;
  const { SectionHeading } = await import("../extensions/SectionHeading");
  function Host() {
    const editor = useEditor({
      extensions: [StarterKit.configure({ heading: false }), SectionHeading],
      content: { type: "doc", content: content as never[] },
      immediatelyRender: true,
    });
    live = editor;
    return <EditorContent editor={editor} />;
  }
  await dom.render(<Host />);
  await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
}
const rowButtons = () => [...dom.host.querySelectorAll(".lesson-section-side-actions")]
  .map((row) => [...row.querySelectorAll("button")].map((b) => b.textContent?.trim()));

describe("Solution heading row: Assign right after Floating", () => {
  afterEach(async () => {
    await act(async () => { live?.destroy(); live = null; });
    await dom.cleanup();
    await new Promise((r) => setTimeout(r, 20));
  });

  it("a worked (floating-number) solution shows Floating then Assign at the top, and opens Assign", async () => {
    await mount([heading("Exercise 1", 3), p("Solve 2x + 3 = 11"), heading("Solution", 4), p("2x = 8"), p("x = 4")]);
    const solutionRow = rowButtons().find((row) => row.includes("Floating"))!;
    expect(solutionRow).toBeTruthy();
    expect(solutionRow.indexOf("Assign")).toBe(solutionRow.indexOf("Floating") + 1);
    expect(dom.host.querySelectorAll(".lesson-assignment-end [data-testid='lesson-assign'], .lesson-assignment-end button").length).toBe(0);
    const assign = dom.host.querySelector<HTMLButtonElement>("[data-testid='lesson-solution-assign']")!;
    await act(async () => assign.click());
    expect(dom.host.querySelector("[data-testid='assign-dialog']")).toBeTruthy();
  }, 20_000);

  it("a multiple-choice question keeps Assign after the correct answer, not beside Floating", async () => {
    await mount([heading("Example 1", 3), p("Which number is even?", "A. 1", "B. 2", "C. 3", "Correct answer is B"),
      heading("Solution", 4), p("2 is divisible by 2.")]);
    expect(dom.host.querySelector("[data-testid='lesson-solution-assign']")).toBeNull();
    expect(dom.host.querySelectorAll(".lesson-assignment-end button").length).toBe(1);
  }, 20_000);
});
