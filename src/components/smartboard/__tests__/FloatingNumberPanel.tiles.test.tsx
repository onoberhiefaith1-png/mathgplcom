import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { boardDom } from "./boardMountSupport";
import { writeFloatingSize } from "@/lib/smartboard/floatingNumberSize";
import { GAME_CHIP_METRICS } from "@/lib/smartboard/floatingNumberSize";
import { PREVIEW_HOLD_MS } from "../FloatingNumberPanel";
import type { Reservoir } from "@/lib/smartboard/presentation";

const FRAGMENTS = ["−(5)", "((5)²", "x=\\frac{□}{□}", "±\\sqrt{□}", "(−1))"];
const reservoir: Reservoir = {
  beatId: "quadratic-l8",
  caption: "Question",
  fragments: FRAGMENTS,
  lines: [{
    equation: "x=\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}",
    fillers: FRAGMENTS,
    containers: [],
    fragmentStart: 0,
    fragmentEnd: FRAGMENTS.length,
  }],
};

let dom: ReturnType<typeof boardDom>;
const pause = async () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)); });

const mount = async (phoneCompact: boolean, width: number) => {
  writeFloatingSize(1);
  dom = boardDom({ width, height: 844 });
  const { FloatingNumberPanel } = await import("../FloatingNumberPanel");
  await dom.render(
    <FloatingNumberPanel
      chromeFg="#111"
      reservoirs={[reservoir]}
      viewIdx={0}
      activeIdx={0}
      visible
      leftPx={0}
      onPing={() => undefined}
      lineNumber={8}
      lineCount={33}
      phoneCompact={phoneCompact}
      phoneControls={<span />}
    />,
  );
  await pause();
};


function precedingText(node: Element, root: Element): string {
  let text = "";
  for (let current: Element | null = node; current && current !== root; current = current.parentElement) {
    for (let sib = current.previousSibling; sib; sib = sib.previousSibling) {
      text = `${sib.textContent ?? ""}${text}`;
    }
  }
  return text.replace(/\s+/g, "");
}
const tiles = () => [...document.querySelectorAll<HTMLButtonElement>('button[title="Tap to use"]')];
const track = () => document.querySelector<HTMLElement>("[data-floating-chip-track]")
  ?? tiles()[0]?.parentElement?.parentElement as HTMLElement;

const preview = () => document.querySelector<HTMLElement>("[data-floating-tile-preview]");
const dispatchPointer = (tile: HTMLButtonElement, type: string, pointerType: string, clientY = 702, clientX = 120) => {
  const event = new MouseEvent(type, { bubbles: true, clientX, clientY });
  Object.assign(event, { pointerType, pointerId: 1, isPrimary: true });
  tile.dispatchEvent(event);
};

async function mountPreviewTile(label: string) {
  dom = boardDom();
  const { FloatingGameTile } = await import("../FloatingNumberPanel");
  const insert = vi.fn();
  await dom.render(<div data-floating-chip-track>
    <FloatingGameTile label={label} color="#111" onClick={insert} />
  </div>);
  const tile = document.querySelector<HTMLButtonElement>("[data-floating-chip-tile]")!;
  tile.getBoundingClientRect = () => ({ top: 700, left: 100, width: 44, height: 44 } as DOMRect);
  tile.parentElement!.getBoundingClientRect = () => ({ top: 696 } as DOMRect);
  return { tile, insert };
}

describe("floating number tray tiles", () => {
  afterEach(async () => {
    writeFloatingSize(1);
    await dom?.cleanup();
  });

  it("reveals the full formatted token above the tray on mouse hover", async () => {
    const { tile, insert } = await mountPreviewTile("x=\\frac{123456}{789}+remainder");
    await act(async () => dispatchPointer(tile, "pointerover", "mouse"));
    expect(preview()?.style.top).toBe("684px");
    expect(preview()?.textContent).toContain("remainder");
    expect(preview()?.querySelector("[data-math-kind='fraction']")).not.toBeNull();
    expect(tile.contains(preview())).toBe(false);
    await act(async () => dispatchPointer(tile, "pointerout", "mouse"));
    expect(preview()).toBeNull();
    expect(insert).not.toHaveBeenCalled();
  });

  it("previews an upper-edge touch hold without typing and preserves a quick tap", async () => {
    const { tile, insert } = await mountPreviewTile("remainder");
    const click = () => tile.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
    vi.useFakeTimers();
    try {
      await act(async () => {
        dispatchPointer(tile, "pointerdown", "touch");
        vi.advanceTimersByTime(PREVIEW_HOLD_MS);
      });
      expect(preview()?.textContent).toBe("remainder");
      expect(insert).not.toHaveBeenCalled();
      await act(async () => {
        dispatchPointer(tile, "pointerup", "touch");
        click();
      });
      expect(preview()).toBeNull();
      expect(insert).not.toHaveBeenCalled();
      await act(async () => {
        dispatchPointer(tile, "pointerdown", "touch");
        dispatchPointer(tile, "pointerup", "touch");
        click();
      });
      expect(insert).toHaveBeenCalledTimes(1);
      await act(async () => {
        dispatchPointer(tile, "pointerdown", "touch");
        dispatchPointer(tile, "pointermove", "touch", 702, 160);
        vi.advanceTimersByTime(PREVIEW_HOLD_MS);
      });
      expect(preview()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("inserts a grouped log token on a 200ms tap and only previews after a deliberate hold", async () => {
    const { tile, insert } = await mountPreviewTile("log_{2}(x)^{3}");
    // Tall power chips used to put the glyph inside the 40% hold zone.
    tile.getBoundingClientRect = () => ({ top: 700, left: 100, width: 72, height: 90 } as DOMRect);
    const click = () => tile.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
    vi.useFakeTimers();
    try {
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
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    { name: "phone compact", phone: true, width: 390 },
    { name: "tablet / desktop frame", phone: false, width: 1440 },
  ])("$name: uniform squares, first chip stays leading, x= and ± stay inline", async ({ phone, width }) => {
    await mount(phone, width);
    const firstPass = tiles();
    expect(firstPass.map((tile) => tile.textContent?.replace(/\s+/g, "")).join(" ")).toContain("−(5)");
    expect(firstPass[0].textContent).toContain("−(5)");
    const sizes = firstPass.map((tile) => ({ w: tile.style.width, h: tile.style.height }));
    expect(new Set(sizes.map((s) => `${s.w}x${s.h}`)).size).toBe(1);
    expect(sizes[0].w).toBe(`${GAME_CHIP_METRICS.minPx}px`);
    expect(sizes[0].h).toBe(sizes[0].w);
    expect(getComputedStyle(track()).justifyContent || track().style.justifyContent).toBe("flex-start");

    const frac = firstPass.find((tile) => tile.querySelector("[data-math-kind='fraction']"))!;
    const flow = frac.querySelector<HTMLElement>("[data-chip-flow='inline']")!;
    const fraction = frac.querySelector("[data-math-kind='fraction']")!;
    expect(flow).toBeTruthy();
    expect(flow.style.whiteSpace).toBe("nowrap");
    expect(flow.style.flexWrap).toBe("nowrap");
    expect(flow.querySelector("wbr")).toBeNull();
    expect(frac.querySelector("wbr")).toBeNull();
    expect(precedingText(fraction, flow)).toMatch(/x=/);
    expect(flow.style.alignItems).toBe("center");

    const radicalChip = firstPass.find((tile) => tile.querySelector("[data-math-kind='radical']"))!;
    const radical = radicalChip.querySelector("[data-math-kind='radical']")!;
    const radicalFlow = radicalChip.querySelector<HTMLElement>("[data-chip-flow='inline']")!;
    expect(radicalFlow.style.whiteSpace).toBe("nowrap");
    expect(precedingText(radical, radicalFlow)).toMatch(/±/);

    const scroller = track();
    Object.defineProperty(scroller, "scrollWidth", { configurable: true, value: 900 });
    Object.defineProperty(scroller, "clientWidth", { configurable: true, value: 220 });
    scroller.scrollLeft = 160;
    expect(scroller.scrollLeft).toBe(160);
    await act(async () => { writeFloatingSize(1.3); });
    await pause();
    expect(track().scrollLeft, "size increase keeps the tray anchored at the first chip").toBe(0);
    const after = tiles();
    expect(after[0].textContent).toContain("−(5)");
    const afterSizes = after.map((tile) => `${tile.style.width}x${tile.style.height}`);
    expect(new Set(afterSizes).size).toBe(1);
    expect(after[0].style.width).toBe(after[0].style.height);
    expect(after[0].style.fontSize).toBe(`${GAME_CHIP_METRICS.fontPx}px`);
  });
});
