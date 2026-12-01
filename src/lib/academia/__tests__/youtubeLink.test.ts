import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
const { youtubeEmbedUrl, youtubeVideoId, youtubePlayerSrc, practiceYoutubeFor, youtubeAllowedOn } = await import("../youtubeLink");
const { youtubeDock, dockMode } = await import("../youtubeDock");

const E = "https://www.youtube.com/embed/dQw4w9WgXcQ";
describe("YouTube link normalisation", () => {
  it.each([
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://youtube.com/watch?feature=share&v=dQw4w9WgXcQ&t=42",
    "youtu.be/dQw4w9WgXcQ",
    "https://youtu.be/dQw4w9WgXcQ?si=abc",
    "https://m.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://www.youtube.com/shorts/dQw4w9WgXcQ",
    "https://www.youtube.com/embed/dQw4w9WgXcQ",
    "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    "  https://www.youtube.com/live/dQw4w9WgXcQ  ",
  ])("%s → embed", (input) => {
    expect(youtubeEmbedUrl(input)).toBe(E);
  });
  it.each(["", "not a link", "https://vimeo.com/12345", "https://example.com/watch?v=dQw4w9WgXcQ", "https://www.youtube.com/watch?v=", "javascript:alert(1)"])("rejects %s", (input) => {
    expect(youtubeEmbedUrl(input)).toBeNull();
  });
  it("reads the id", () => expect(youtubeVideoId("https://youtu.be/abcdef12345")).toBe("abcdef12345"));
  it("never autoplays", () => {
    const src = youtubePlayerSrc(E);
    expect(src).toContain("autoplay=0");
    expect(src).not.toContain("autoplay=1");
    expect(youtubePlayerSrc("https://evil.example/embed/x")).toBe("");
  });
  it("reuses the Course Builder's media.ts helper", () => {
    expect(readFileSync("src/lib/academia/youtubeLink.ts", "utf8")).toContain('from "@/lib/courses/media"');
  });
});

describe("YouTube is Practice only", () => {
  const a = { practice_youtube_url: E };
  it("Practice offers it; Play never does", () => {
    expect(practiceYoutubeFor(a, "practice")).toBe(E);
    expect(practiceYoutubeFor(a, "play")).toBeNull();
    expect(practiceYoutubeFor({ practice_youtube_url: null }, "practice")).toBeNull();
  });
  it("the shared player stops on Play pages", () => {
    expect(youtubeAllowedOn("/academia/practice/c/a")).toBe(true);
    expect(youtubeAllowedOn("/academia/mcq/x")).toBe(true);
    expect(youtubeAllowedOn("/game/play/g1")).toBe(false);
    expect(youtubeAllowedOn("/academia/adventure/a1")).toBe(false);
  });
  it("the Play page never renders the YouTube button", () => {
    expect(readFileSync("src/pages/imagine/ImaginePlayPage.tsx", "utf8")).not.toMatch(/practice_youtube_url|youtubeDock/);
  });
});

describe("one shared player", () => {
  beforeEach(() => youtubeDock.reset());
  it("split → mini on close of the split, same video kept", () => {
    const slot = { isConnected: true } as unknown as HTMLElement;
    youtubeDock.open(E, "Q1");
    youtubeDock.attach(slot);
    expect(dockMode(youtubeDock.get())).toBe("split");
    youtubeDock.detach(slot);
    expect(dockMode(youtubeDock.get())).toBe("mini");
    expect(youtubeDock.get().src).toBe(E);
    youtubeDock.close();
    expect(dockMode(youtubeDock.get())).toBe("closed");
  });
  it("re-opening the same video does not restart it", () => {
    youtubeDock.open(E, "Q1");
    const before = youtubeDock.get();
    youtubeDock.open(E);
    expect(youtubeDock.get()).toBe(before);
  });
  it("an old slot detaching does not steal a newer split", () => {
    const a = {} as HTMLElement, b = {} as HTMLElement;
    youtubeDock.open(E); youtubeDock.attach(a); youtubeDock.attach(b); youtubeDock.detach(a);
    expect(youtubeDock.get().slot).toBe(b);
  });
  it("is mounted once at the app root", () => {
    expect(readFileSync("src/routes/__root.tsx", "utf8")).toContain("<YouTubeDock />");
  });
});

describe("Practice link kept with the video settings until the column exists", () => {
  it("reads practice_video.youtubeUrl when practice_youtube_url is absent", () => {
    expect(practiceYoutubeFor({ practice_video: { videoPath: null, youtubeUrl: E } }, "practice")).toBe(E);
    expect(practiceYoutubeFor({ practice_video: { youtubeUrl: E } }, "play")).toBeNull();
  });
});

describe("MCQ activity frame", async () => {
  const { isMcqEmbedWindow, embeddedActivityHref, MCQ_EMBED_FRAME } = await import("../mcq/embed");
  it("only a named child frame is the MCQ embed", () => {
    const top = {};
    expect(isMcqEmbedWindow({ name: MCQ_EMBED_FRAME, self: {}, top })).toBe(true);
    expect(isMcqEmbedWindow({ name: "other", self: {}, top })).toBe(false);
    const w = { name: MCQ_EMBED_FRAME } as { name: string; self?: unknown; top?: unknown };
    w.self = w; w.top = w;
    expect(isMcqEmbedWindow(w)).toBe(false);
  });
  it("opens the Academia card, or the MCQ page for an MCQ activity", () => {
    expect(embeddedActivityHref({ id: "a", kind: "question" })).toBe("/academia/activity/a");
    expect(embeddedActivityHref({ id: "a", kind: "adventure" })).toBe("/academia/activity/a");
    expect(embeddedActivityHref({ id: "m", kind: "mcq" })).toBe("/academia/mcq/m");
  });
  it("the app chrome steps aside inside the frame", () => {
    const root = readFileSync("src/routes/__root.tsx", "utf8");
    expect(root).toContain("{!mcqEmbed && <GlobalBackButton />}");
    expect(readFileSync("src/components/workspace/WorkspaceLayout.tsx", "utf8")).toContain("data-mcq-embed");
  });
});
