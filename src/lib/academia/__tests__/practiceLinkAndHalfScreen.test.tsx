// NB-9 finish: "Add link" accepts YouTube / Vimeo / a video file; the half-screen
// MCQ region shows no video and no split; numbers fold while an activity is open.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
const { practiceLinkEmbedUrl, practiceLinkKind, practicePlayerSrc, practiceYoutubeFor } = await import("../youtubeLink");
const { MCQ_EMBED_FRAME, mcqEmbedVideoAllowed, setMcqEmbedFull } = await import("../mcq/embed");

describe("Add link: a link that just plays", () => {
  it.each([
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://www.youtube.com/embed/dQw4w9WgXcQ", "youtube"],
    ["https://vimeo.com/76979871", "https://player.vimeo.com/video/76979871", "vimeo"],
    ["https://player.vimeo.com/video/76979871", "https://player.vimeo.com/video/76979871", "vimeo"],
    ["https://cdn.example.com/lessons/surds.mp4", "https://cdn.example.com/lessons/surds.mp4", "file"],
    ["https://cdn.example.com/a.webm?token=1", "https://cdn.example.com/a.webm?token=1", "file"],
  ])("%s", (input, embed, kind) => {
    expect(practiceLinkEmbedUrl(input)).toBe(embed);
    expect(practiceLinkKind(embed)).toBe(kind);
    expect(practicePlayerSrc(embed)).not.toContain("autoplay=1");
  });
  it.each(["", "http://cdn.example.com/a.mp4", "https://example.com/page", "javascript:alert(1)", "https://vimeo.com/channels"])("rejects %s", (input) => {
    expect(practiceLinkEmbedUrl(input)).toBeNull();
  });
  it("Practice plays a saved Vimeo link; Play never does", () => {
    const a = { practice_youtube_url: "https://player.vimeo.com/video/76979871" };
    expect(practiceYoutubeFor(a, "practice")).toBe(a.practice_youtube_url);
    expect(practiceYoutubeFor(a, "play")).toBeNull();
  });
  it("the database check allows the same three link kinds", () => {
    const sql = readFileSync("supabase/migrations/20261201090000_academia_mcq_links_and_practice_youtube.sql", "utf8");
    expect(sql).toContain("player\\.vimeo\\.com/video/");
    expect(sql).toMatch(/mp4\|webm/);
  });
  it("the activity page and the Session card both offer Add video and Add link", () => {
    const choices = readFileSync("src/components/academia/ActivityVideoChoices.tsx", "utf8");
    expect(choices).toContain('"Add video"');
    expect(choices).toContain('"Add link"');
    expect(choices).toContain("QuestionVideoEditor");
    expect(readFileSync("src/pages/academia/AcademiaActivityPage.tsx", "utf8")).toContain("<ActivityVideoChoices");
    expect(readFileSync("src/pages/academia/AcademiaSessionPage.tsx", "utf8")).toContain("<ActivityVideoChoices");
  });
});

describe("half screen: no video, no split", () => {
  const framed = (parent: Window) => {
    const frame = { name: MCQ_EMBED_FRAME, self: {}, top: {}, parent } as unknown as Window;
    vi.stubGlobal("window", frame);
    return () => vi.unstubAllGlobals();
  };
  it("outside the region video is always allowed", () => {
    expect(mcqEmbedVideoAllowed()).toBe(true);
  });
  it("inside the region it follows the region's full screen", () => {
    const parent = new EventTarget() as unknown as Window;
    const seen: boolean[] = [];
    parent.addEventListener("mcq-embed-full", () => seen.push(!!(parent as any).__mcqEmbedFull));
    const restore = framed(parent);
    try {
      expect(mcqEmbedVideoAllowed()).toBe(false);
      setMcqEmbedFull(true, parent);
      expect(mcqEmbedVideoAllowed()).toBe(true);
      setMcqEmbedFull(false, parent);
      expect(mcqEmbedVideoAllowed()).toBe(false);
    } finally { restore(); }
    expect(seen).toEqual([true, false]);
  });
  it("the Practice page hides the Video button, the split and the uploaded video in half screen", () => {
    const src = readFileSync("src/pages/student/AssessmentBoardPage.tsx", "utf8");
    expect(src).toContain("useMcqEmbedVideoAllowed()");
    expect(src).toContain("const youtubeButton = youtube && videoAllowed ?");
    expect(src).toContain("ytSplit && youtube && videoAllowed ?");
    expect(src).toContain("const videoOn = videoAllowed && videoReady(video)");
    expect(src).toContain("youtubeDock.close()");
  });
  it("the region tells the frame when it goes full screen", () => {
    expect(readFileSync("src/components/academia/mcq/McqSolutionMenu.tsx", "utf8")).toContain("setMcqEmbedFull(full || native)");
  });
});
