// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { AssetSelectionProvider, useRegisterAssetEditor } from "@/hooks/useAssetSelection";
import { PropertiesPanel } from "../PropertiesPanel";

vi.mock("@/components/ui/responsive-panel", () => ({
  useSheetPanels: () => false,
  ResponsivePanel: () => null,
}));
vi.mock("../AddToLibraryDialog", () => ({ AddToLibraryDialog: () => null }));

describe("Properties Panel layout feedback", () => {
  it("does not resize the drawing region when the registered controls refresh", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    let refresh: (() => void) | undefined;
    function Asset() {
      const [revision, setRevision] = useState(0);
      refresh = () => setRevision((n) => n + 1);
      useRegisterAssetEditor(true, "geometry:layout-test", "Geometry", <input value={revision} readOnly />);
      return null;
    }
    const setProperty = vi.spyOn(document.documentElement.style, "setProperty");
    try {
      await act(async () => root.render(<AssetSelectionProvider><Asset /><PropertiesPanel /></AssetSelectionProvider>));
      const writesAfterOpening = setProperty.mock.calls.length;
      expect(document.documentElement.style.getPropertyValue("--properties-panel-width")).toBe("clamp(240px, 20vw, 460px)");
      for (let n = 0; n < 5; n += 1) {
        await act(async () => refresh?.());
      }
      expect(setProperty.mock.calls.length).toBe(writesAfterOpening);
    } finally {
      await act(async () => root.unmount());
      host.remove();
      setProperty.mockRestore();
      vi.unstubAllGlobals();
    }
  });
});