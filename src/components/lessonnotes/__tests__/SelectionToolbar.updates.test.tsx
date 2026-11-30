// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { expect, it, vi } from "vitest";
import { SelectionToolbar } from "../SelectionToolbar";

vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));

it("settles after selecting a node instead of dispatching menu-option transactions indefinitely", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const editor = new Editor({ extensions: [StarterKit], content: "<p>Geometry</p><hr>" });
  let transactions = 0;
  editor.on("transaction", () => { transactions += 1; });
  try {
    const render = () => root.render(<SelectionToolbar editor={editor} onAiEdit={() => {}} />);
    await act(async () => { render(); });
    // A selected diagram is a non-empty node selection, just like this rule.
    await act(async () => { editor.commands.setNodeSelection(10); });
    const baseline = transactions;
    for (let n = 0; n < 5; n += 1) {
      await act(async () => { render(); });
    }
    expect(transactions).toBe(baseline);
  } finally {
    await act(async () => root.unmount());
    editor.destroy();
    host.remove();
    vi.unstubAllGlobals();
  }
});