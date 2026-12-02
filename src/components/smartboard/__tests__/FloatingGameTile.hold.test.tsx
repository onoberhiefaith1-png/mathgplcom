// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FloatingGameTile, PREVIEW_HOLD_MS } from "../FloatingNumberPanel";

const preview = () => document.querySelector<HTMLElement>("[data-floating-tile-preview]");
const dispatchPointer = (tile: HTMLButtonElement, type: string, pointerType: string, clientY = 702, clientX = 120) => {
  const event = new MouseEvent(type, { bubbles: true, clientX, clientY });
  Object.assign(event, { pointerType, pointerId: 1, isPrimary: true });
  tile.dispatchEvent(event);
};

describe("grouped log floating-number chips", () => {
  let root: Root;
  let host: HTMLDivElement;
  afterEach(async () => {
    await act(async () => { root?.unmount(); });
    host?.remove();
    vi.useRealTimers();
  });

  it("inserts a log token on a 200ms tap and only previews after a deliberate hold", async () => {
    host = document.createElement("div");
    host.setAttribute("data-floating-chip-track", "1");
    document.body.append(host);
    root = createRoot(host);
    const insert = vi.fn();
    await act(async () => {
      root.render(<FloatingGameTile label="log_{2}(x)^{3}" color="#111" onClick={insert} />);
    });
    const tile = host.querySelector<HTMLButtonElement>("[data-floating-chip-tile]")!;
    tile.getBoundingClientRect = () => ({ top: 700, left: 100, width: 72, height: 90, right: 172, bottom: 790, x: 100, y: 700, toJSON() {} } as DOMRect);
    host.getBoundingClientRect = () => ({ top: 696, left: 0, width: 400, height: 100, right: 400, bottom: 796, x: 0, y: 696, toJSON() {} } as DOMRect);
    const click = () => tile.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
    vi.useFakeTimers();
    await act(async () => {
      dispatchPointer(tile, "pointerdown", "touch");
      vi.advanceTimersByTime(200);
      dispatchPointer(tile, "pointerup", "touch");
      click();
    });
    expect(preview()).toBeNull();
    expect(insert).toHaveBeenCalledTimes(1);
    insert.mockClear();
    await act(async () => {
      dispatchPointer(tile, "pointerdown", "touch");
      vi.advanceTimersByTime(PREVIEW_HOLD_MS);
    });
    expect(preview()).not.toBeNull();
    await act(async () => {
      dispatchPointer(tile, "pointerup", "touch");
      click();
    });
    expect(insert).not.toHaveBeenCalled();
  });
});
