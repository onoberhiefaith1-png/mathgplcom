import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  LANDSCAPE, PORTRAIT, ZOOM_MAX, baseSize, formatTime, toggleFit, canNudge, clampAxis, clampView, contentSize, isMoved, nudge, panBy, withFit, zoomAt,
} from "../videoView";
import { youtubePlayerSrc } from "../youtubeLink";

// Faith's touch screen: the split's video panel, roughly 0.42 × a 1920×1080 screen.
const panel = { w: 800, h: 1000 };

describe("NB-20 video window — fit sizes", () => {
  it("Landscape is today's fit: the whole video, black above and below", () => {
    const s = baseSize(panel, "landscape");
    expect(s.w).toBe(800);
    expect(s.h).toBeCloseTo(450);
    const v = clampView(panel, LANDSCAPE);
    expect(v.x).toBe(0);
    expect(v.y).toBeCloseTo(275); // centred band
  });
  it("Portrait fills the full panel height and hides the extra width", () => {
    const s = baseSize(panel, "portrait");
    expect(s.h).toBe(1000);
    expect(s.w).toBeCloseTo(1777.8, 1);
  });
  it("Portrait on a panel wider than the video keeps full height, left-aligned, right side dark", () => {
    const wide = { w: 1600, h: 400 };
    const s = baseSize(wide, "portrait");
    expect(s.h).toBe(400);
    expect(s.w).toBeCloseTo(711.1, 1);
    const v = clampView(wide, { ...PORTRAIT, x: 300 });
    expect(v.x).toBe(0); // starts at the left edge, never centred or dragged off it
    expect(v.y).toBe(0);
  });
  it("Portrait is the default view", () => {
    expect(PORTRAIT).toEqual({ fit: "portrait", zoom: 1, x: 0, y: 0 });
  });
  it("one Landscape button toggles Landscape ⇄ Portrait, each back at zoom 1", () => {
    const zoomed = panBy(panel, zoomAt(panel, withFit(panel, "portrait"), 2), -300, -200);
    const land = toggleFit(panel, zoomed);
    expect(land.fit).toBe("landscape");
    expect(land.zoom).toBe(1);
    expect(land.y).toBeCloseTo(275);
    const back = toggleFit(panel, land);
    expect(back).toMatchObject({ fit: "portrait", zoom: 1, x: 0, y: 0 });
  });
  it("Portrait starts at the board's left edge, top aligned", () => {
    const v = withFit(panel, "portrait");
    expect(v).toMatchObject({ fit: "portrait", zoom: 1, x: 0, y: 0 });
    expect(isMoved(v)).toBe(true);
    expect(isMoved(withFit(panel, "landscape"))).toBe(false);
  });
});

describe("pan clamping", () => {
  it("clampAxis centres content that fits and keeps overflowing content's edges outside", () => {
    expect(clampAxis(123, 400, 800)).toBe(200);
    expect(clampAxis(50, 1200, 800)).toBe(0);
    expect(clampAxis(-900, 1200, 800)).toBe(-400);
    expect(clampAxis(-150, 1200, 800)).toBe(-150);
  });
  it("swiping left slides to the right side of the board, never past its edge", () => {
    let v = withFit(panel, "portrait");
    v = panBy(panel, v, -500, 0);
    expect(v.x).toBe(-500);
    v = panBy(panel, v, -5000, 0);
    expect(v.x).toBeCloseTo(800 - 1777.78, 1); // right edge meets the panel's right edge
    v = panBy(panel, v, 99999, 0);
    expect(v.x).toBe(0);
  });
  it("in Portrait at zoom 1 there is nothing to slide vertically", () => {
    const v = panBy(panel, withFit(panel, "portrait"), 0, -300);
    expect(v.y).toBe(0);
    expect(canNudge(panel, v, "down")).toBe(false);
    expect(canNudge(panel, v, "up")).toBe(false);
  });
  it("◀ ▶ step a quarter of the panel and stop at the edges", () => {
    let v = withFit(panel, "portrait");
    expect(canNudge(panel, v, "left")).toBe(false);
    expect(canNudge(panel, v, "right")).toBe(true);
    v = nudge(panel, v, "right");
    expect(v.x).toBe(-200);
    v = nudge(panel, v, "left");
    expect(v.x).toBe(0);
    for (let i = 0; i < 20; i++) v = nudge(panel, v, "right");
    expect(canNudge(panel, v, "right")).toBe(false);
  });
  it("Landscape at zoom 1 never moves", () => {
    const v = panBy(panel, clampView(panel, LANDSCAPE), -300, -300);
    expect(v.x).toBe(0);
    expect(v.y).toBeCloseTo(275);
  });
});

describe("zoom", () => {
  it("zooming keeps the point under the finger / centre still", () => {
    const v0 = withFit(panel, "portrait");
    const at = { x: 400, y: 500 };
    const v1 = zoomAt(panel, v0, 2, at);
    expect(v1.zoom).toBe(2);
    // The video point under `at` before…
    const u = (at.x - v0.x) / contentSize(panel, v0).w;
    const t = (at.y - v0.y) / contentSize(panel, v0).h;
    // …is still under it after.
    expect(v1.x + u * contentSize(panel, v1).w).toBeCloseTo(at.x);
    expect(v1.y + t * contentSize(panel, v1).h).toBeCloseTo(at.y);
  });
  it("once zoomed beyond the height the video slides both ways, clamped", () => {
    let v = zoomAt(panel, withFit(panel, "portrait"), 2);
    v = panBy(panel, v, 0, -5000);
    expect(v.y).toBe(1000 - 2000);
    v = panBy(panel, v, 0, 5000);
    expect(v.y).toBe(0);
  });
  it("zoom is limited between 1 and the maximum", () => {
    let v = withFit(panel, "portrait");
    for (let i = 0; i < 30; i++) v = zoomAt(panel, v, 1.25);
    expect(v.zoom).toBe(ZOOM_MAX);
    for (let i = 0; i < 30; i++) v = zoomAt(panel, v, 0.8);
    expect(v.zoom).toBe(1);
    expect(v.x).toBeLessThanOrEqual(0);
    expect(v.x).toBeGreaterThanOrEqual(800 - contentSize(panel, v).w - 1e-6);
  });
  it("zoom works from Landscape too and zooming back out recentres the band", () => {
    const z = zoomAt(panel, clampView(panel, LANDSCAPE), 3);
    expect(isMoved(z)).toBe(true);
    const back = zoomAt(panel, z, 1 / 3);
    expect(back.zoom).toBeCloseTo(1);
    expect(back.y).toBeCloseTo(275);
  });
  it("a resized panel re-clamps a stale offset", () => {
    const v = panBy(panel, withFit(panel, "portrait"), -900, 0);
    const smaller = { w: 800, h: 600 };
    expect(clampView(smaller, v).x).toBeGreaterThanOrEqual(800 - contentSize(smaller, v).w);
  });
});

describe("the player is moved, never reloaded", () => {
  const dock = readFileSync("src/components/academia/YouTubeDock.tsx", "utf8");
  const stage = readFileSync("src/components/academia/VideoPanZoom.tsx", "utf8");
  it("the iframe keeps one key (its video) and sits inside the pan/zoom stage", () => {
    expect(dock).toContain("<VideoPanZoom");
    expect(dock).toMatch(/key=\{s\.src\}/);
    expect(stage).toMatch(/translate3d\(/);
  });
  it("the drag layer only exists while the video is moved", () => {
    expect(stage).toMatch(/moved && \(\s*<div[\s\S]*data-video-drag/);
  });
  it("starts in Portrait and pins its control bar outside the moving wrapper", () => {
    expect(stage).toMatch(/useState<VideoView>\(PORTRAIT\)/);
    const content = stage.indexOf("data-video-content");
    const windowEnd = stage.indexOf("data-video-controls");
    expect(content).toBeGreaterThan(0);
    expect(windowEnd).toBeGreaterThan(content);
    expect(stage).toMatch(/aria-label="Playhead"/);
  });
  it("YouTube accepts play / pause from the page (IFrame API)", () => {
    expect(youtubePlayerSrc("https://www.youtube.com/embed/dQw4w9WgXcQ")).toContain("enablejsapi=1");
    expect(dock).toContain('"pauseVideo"');
    expect(dock).toContain('"playVideo"');
    expect(dock).toContain('"seekTo"');
  });
});

describe("pinned playhead", () => {
  it("formats times", () => {
    expect(formatTime(0)).toBe("0:00");
    expect(formatTime(75.9)).toBe("1:15");
    expect(formatTime(3725)).toBe("1:02:05");
    expect(formatTime(Number.NaN)).toBe("0:00");
  });
});
