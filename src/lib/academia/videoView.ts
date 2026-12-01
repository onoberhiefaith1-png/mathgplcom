/**
 * NB-20: the split-view video as a window onto a wider screen.
 *
 * Portrait  = the DEFAULT: the video fills the panel's full height, starting
 *             at the left edge; the part wider than the panel is hidden and
 *             the student slides it into view (on a panel wider than the
 *             video, the unused right side stays dark).
 * Landscape = today's fit (the whole video, black above and below).
 * Zoom      = scales further; then the video slides both ways.
 *
 * Pure maths, no DOM: sizes and offsets in CSS pixels of the panel. The
 * player only ever gets a new size / translate — the iframe never reloads.
 */
export type VideoFit = "landscape" | "portrait";
export interface VideoView {
  fit: VideoFit;
  /** 1 = the fit itself; up to ZOOM_MAX. */
  zoom: number;
  /** Left / top of the video inside the panel (≤ 0 when it overflows). */
  x: number;
  y: number;
}
export interface PanelSize { w: number; h: number }

export const VIDEO_ASPECT = 16 / 9;
export const ZOOM_MIN = 1;
export const ZOOM_MAX = 4;
export const ZOOM_STEP = 1.25;

export const LANDSCAPE: VideoView = { fit: "landscape", zoom: 1, x: 0, y: 0 };
export const PORTRAIT: VideoView = { fit: "portrait", zoom: 1, x: 0, y: 0 };

const clampNum = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The video's size at zoom 1 for this fit. */
export function baseSize(panel: PanelSize, fit: VideoFit, aspect = VIDEO_ASPECT): PanelSize {
  const W = Math.max(0, panel.w), H = Math.max(0, panel.h);
  // Portrait: always the full height, however wide that makes the video.
  if (fit === "portrait") return { w: H * aspect, h: H };
  const w = Math.min(W, H * aspect);
  return { w, h: w / aspect };
}

export function contentSize(panel: PanelSize, view: Pick<VideoView, "fit" | "zoom">, aspect = VIDEO_ASPECT): PanelSize {
  const b = baseSize(panel, view.fit, aspect);
  const z = clampNum(view.zoom, ZOOM_MIN, ZOOM_MAX);
  return { w: b.w * z, h: b.h * z };
}

/**
 * One axis. Content that fits sits centred ("center") or at the start
 * ("start", Portrait's left edge); content that overflows can never show a
 * gap past its own edges.
 */
export function clampAxis(offset: number, content: number, panel: number, align: "center" | "start" = "center"): number {
  if (content <= panel) return align === "start" ? 0 : (panel - content) / 2;
  return clampNum(offset, panel - content, 0);
}

export function clampView(panel: PanelSize, view: VideoView, aspect = VIDEO_ASPECT): VideoView {
  const zoom = clampNum(Number.isFinite(view.zoom) ? view.zoom : 1, ZOOM_MIN, ZOOM_MAX);
  const size = contentSize(panel, { fit: view.fit, zoom }, aspect);
  return {
    fit: view.fit,
    zoom,
    x: clampAxis(view.x, size.w, panel.w, view.fit === "portrait" ? "start" : "center"),
    y: clampAxis(view.y, size.h, panel.h),
  };
}

/** Drag / swipe by (dx, dy) screen pixels — the video follows the finger. */
export function panBy(panel: PanelSize, view: VideoView, dx: number, dy: number, aspect = VIDEO_ASPECT): VideoView {
  return clampView(panel, { ...view, x: view.x + dx, y: view.y + dy }, aspect);
}

/** ◀ ▶ ▲ ▼ buttons: show more of that side, a quarter of the panel per press. */
export function nudge(panel: PanelSize, view: VideoView, dir: "left" | "right" | "up" | "down", aspect = VIDEO_ASPECT): VideoView {
  const sx = panel.w * 0.25, sy = panel.h * 0.25;
  const d = { left: [sx, 0], right: [-sx, 0], up: [0, sy], down: [0, -sy] }[dir];
  return panBy(panel, view, d[0], d[1], aspect);
}

/** Zoom by `factor`, keeping the point `at` (panel pixels) still. */
export function zoomAt(panel: PanelSize, view: VideoView, factor: number, at?: { x: number; y: number }, aspect = VIDEO_ASPECT): VideoView {
  const p = at ?? { x: panel.w / 2, y: panel.h / 2 };
  const zoom = clampNum(view.zoom * factor, ZOOM_MIN, ZOOM_MAX);
  const before = contentSize(panel, view, aspect);
  const after = contentSize(panel, { fit: view.fit, zoom }, aspect);
  const rx = before.w > 0 ? after.w / before.w : 1;
  const ry = before.h > 0 ? after.h / before.h : 1;
  return clampView(panel, { fit: view.fit, zoom, x: p.x - (p.x - view.x) * rx, y: p.y - (p.y - view.y) * ry }, aspect);
}

/** Portrait starts at the board's left edge (where writing begins); Landscape resets. */
export function withFit(panel: PanelSize, fit: VideoFit, aspect = VIDEO_ASPECT): VideoView {
  return clampView(panel, { fit, zoom: 1, x: 0, y: 0 }, aspect);
}

/** The one Landscape button: Portrait ⇄ Landscape, each back at zoom 1. */
export function toggleFit(panel: PanelSize, view: VideoView, aspect = VIDEO_ASPECT): VideoView {
  return withFit(panel, view.fit === "portrait" ? "landscape" : "portrait", aspect);
}

/** m:ss (or h:mm:ss) for the pinned playhead. */
export function formatTime(seconds: number): string {
  const t = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  const ss = String(s).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** Anything other than today's fit needs the drag layer over the player. */
export const isMoved = (view: VideoView) => view.fit === "portrait" || view.zoom > 1;

/** Can the video still slide this way? (Greys out the matching button.) */
export function canNudge(panel: PanelSize, view: VideoView, dir: "left" | "right" | "up" | "down", aspect = VIDEO_ASPECT): boolean {
  const next = nudge(panel, view, dir, aspect);
  return Math.abs(next.x - view.x) > 0.5 || Math.abs(next.y - view.y) > 0.5;
}
