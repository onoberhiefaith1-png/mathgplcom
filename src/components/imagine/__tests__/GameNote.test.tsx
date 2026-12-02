// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { render } from "@testing-library/react";
import { GameNote } from "../GameNote";
import ImagineStage from "../ImagineStage";
import { latexToTree } from "@/lib/smartboard/mathTreeLatex";
import { makeGame } from "@/lib/slate/defaults";
import { defaultTextConfig } from "@/lib/slate/textConfig";
import { defaultScene } from "@/lib/slate/environments";
import type { Game, Slot } from "@/lib/slate/types";
import type { TextAlign } from "@/lib/slate/text3d";
import type { GameMathLine } from "@/lib/slate/structuredMath";

vi.mock("@/lib/slate/gameSound", () => ({
  prepareGameSounds: async () => {},
  stopBackgroundSound: vi.fn(),
  applyBackgroundSound: vi.fn(),
  playRewardSound: vi.fn(),
}));

const mathLine = (src: string): GameMathLine => ({
  rows: [{ sourceRow: 0, row: latexToTree(src), cursor: null }],
});

const writingSlot = (index: number, text: string, note: string | undefined, align: TextAlign): Slot => ({
  id: `nb25-${index}`,
  text,
  structuredMath: mathLine(text),
  ...(note ? { structuredNote: note } : {}),
  hiddenContent: "",
  contentState: "visible",
  rewards: [],
  scene: defaultScene(index),
  textConfig: { ...defaultTextConfig(), align },
});

/** Compact log-question game used only by this test (the DEV preview fixture is not on live). */
function logNoteGame(align: TextAlign = "right"): Game {
  const game = makeGame({
    name: "Logarithms",
    topic: "Logs",
    subtopic: "Laws of logarithms",
    surfaceId: "plain",
    lines: 4,
    background: { src: null, assetId: null, kind: "image", scale: 1, x: 0, y: 0, opacity: 1 },
  });
  game.settings.text = { ...game.settings.text, align };
  game.slots = [
    writingSlot(0, "Solve log_{2}(x-1)+log_{2}(x+1)=3", undefined, align),
    writingSlot(1, "log_{2}(x-1)+log_{2}(x+1)=3", "Recall: log_{a}u+log_{a}v=log_{a}(uv)", align),
    writingSlot(2, "log_{2}[(x-1)(x+1)]=3", "Recall: log_{a}(uv)=log_{a}u+log_{a}v", align),
    writingSlot(3, "x=3 or x=-3", "Domain restriction\nThe arguments of both logarithms must be positive. x-1>0 and x+1>0", align),
  ];
  return game;
}

describe("GameNote", () => {
  it("renders a log law fully, as mathematics, not as raw braces", () => {
    const { container } = render(<GameNote text="Recall: log_{a}u+log_{a}v=log_{a}(uv)" />);
    const note = container.querySelector("[data-game-note]")!;
    expect(note).toBeTruthy();
    expect(note.textContent).toContain("Recall:");
    expect(note.textContent).toMatch(/log/);
    expect(note.textContent).toMatch(/uv/);
    expect(note.textContent).not.toContain("_{");
    expect(note.textContent).not.toContain("log_{a}");
    expect(note.querySelector("sub")?.textContent).toBe("a");
    expect((note as HTMLElement).style.textAlign).toBe("left");
  });

  it("keeps the full Recall identity on the second line, not just the heading", () => {
    const { container } = render(<GameNote text="Recall: log_{a}(uv)=log_{a}u+log_{a}v" />);
    const note = container.querySelector("[data-game-note]")!;
    expect(note.textContent).toContain("Recall:");
    expect(note.textContent).toMatch(/log/);
    expect(note.textContent).toMatch(/uv/);
    expect(note.textContent).not.toContain("_{");
  });
});

describe("ImagineStage teaching notes", () => {
  let root: Root;
  let host: HTMLDivElement;
  afterEach(async () => {
    await act(async () => { root?.unmount(); });
    host?.remove();
  });

  it("starts each note at the same left edge as that line's mathematics, even when the game text is right-aligned", async () => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    const game = logNoteGame("right");
    await act(async () => {
      root.render(
        <ImagineStage game={game} selection={{ kind: "none" }} onSelect={() => undefined} textSizeViewport="desktop" />,
      );
    });
    const surfaces = [...host.querySelectorAll<HTMLElement>("[data-slot]")];
    expect(surfaces.length).toBe(4);
    for (const surface of surfaces) {
      const note = surface.querySelector<HTMLElement>("[data-game-note]");
      if (!note) continue;
      const math = surface.querySelector<HTMLElement>("[data-game-surface-flow]");
      expect(math).toBeTruthy();
      expect(note.style.textAlign).toBe("left");
      expect(note.parentElement).toBe(math?.parentElement);
    }
    const domain = surfaces.at(-1)!;
    expect(domain.querySelector("[data-game-surface-flow]")?.textContent).toContain("x=3");
    const note = domain.querySelector("[data-game-note]")!;
    expect(note.textContent).toContain("Domain restriction");
    expect(note.textContent).toContain("must be positive");
    const line1 = surfaces[1].querySelector("[data-game-note]")!;
    const line2 = surfaces[2].querySelector("[data-game-note]")!;
    expect(line1.textContent).toContain("Recall:");
    expect(line1.textContent).toMatch(/uv/);
    expect(line1.querySelector("sub")?.textContent).toBe("a");
    expect(line2.textContent).toContain("Recall:");
    expect(line2.textContent).toMatch(/uv/);
    expect(line2.textContent).not.toContain("_{");
  });
});
