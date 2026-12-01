/**
 * NB-20: a window onto the split-view video.
 *
 * Portrait (the default) fills the panel's full height from the left edge;
 * the student drags / swipes the video left and right (or presses ◀ ▶) to
 * bring the teacher's writing into view, and pinches (or presses − +) to
 * zoom about the pinch point. One Landscape button toggles today's whole
 * video fit and back.
 *
 * The player (children) is never remounted: it stays the same element and
 * only its wrapper's size and translate change, so the video keeps playing.
 * A cross-origin iframe swallows pointer events, so a transparent drag layer
 * covers it while it is moved; a tap on that layer (no drag) is play / pause.
 * The control bar (play / pause, playhead, Landscape, zoom) is pinned to the
 * panel, outside the moving wrapper, and drives the player through its API.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Pause, Play, RectangleHorizontal, RectangleVertical, ZoomIn, ZoomOut } from "lucide-react";
import {
  PORTRAIT, VIDEO_ASPECT, ZOOM_MAX, ZOOM_MIN, ZOOM_STEP, canNudge, clampView, contentSize, formatTime, isMoved, nudge, panBy, toggleFit, zoomAt,
  type PanelSize, type VideoView,
} from "@/lib/academia/videoView";

/** Height of the pinned control bar (it overlays the panel's bottom). */
export const CONTROL_BAR_PX = 76;
/** Movement (px) under which a press counts as a tap. */
const TAP_SLOP = 8;

export interface VideoPlayerControls {
  playing: boolean;
  /** Seconds; duration 0 = not known yet. */
  time: number;
  duration: number;
  onTogglePlay: () => void;
  /** `final` false while the student is still dragging the playhead. */
  onSeek: (seconds: number, final: boolean) => void;
}

interface Props {
  /** Controls show only in the split; the mini player is left as it is. */
  active: boolean;
  player?: VideoPlayerControls;
  aspect?: number;
  children: ReactNode;
}

export default function VideoPanZoom({ active, player, aspect = VIDEO_ASPECT, children }: Props) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [panel, setPanel] = useState<PanelSize>({ w: 0, h: 0 });
  const [view, setView] = useState<VideoView>(PORTRAIT);
  const [scrub, setScrub] = useState<number | null>(null);

  useLayoutEffect(() => {
    const el = panelRef.current;
    if (!el) return;
    const read = () => {
      const r = el.getBoundingClientRect();
      setPanel((p) => (Math.round(p.w) === Math.round(r.width) && Math.round(p.h) === Math.round(r.height) ? p : { w: r.width, h: r.height }));
    };
    read();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(read) : null;
    ro?.observe(el);
    window.addEventListener("resize", read);
    return () => { ro?.disconnect(); window.removeEventListener("resize", read); };
  }, []);

  // Each time the split opens it starts in Portrait.
  useEffect(() => { if (!active) setView(PORTRAIT); }, [active]);
  // A resized panel keeps the view inside its edges.
  useEffect(() => { setView((v) => clampView(panel, v, aspect)); }, [panel, aspect]);

  const moved = active && isMoved(view) && panel.w > 0;
  const size = contentSize(panel, view, aspect);

  // ── drag / swipe / pinch on the transparent layer ──
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ travel: number; pinch: number | null; multi: boolean }>({ travel: 0, pinch: null, multi: false });
  const local = (e: { clientX: number; clientY: number }) => {
    const r = panelRef.current?.getBoundingClientRect();
    return { x: e.clientX - (r?.left ?? 0), y: e.clientY - (r?.top ?? 0) };
  };
  const spread = () => {
    const [a, b] = [...pointers.current.values()];
    return a && b ? { d: Math.hypot(a.x - b.x, a.y - b.y), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } } : null;
  };
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch { /* synthetic pointer */ }
    pointers.current.set(e.pointerId, local(e));
    if (pointers.current.size === 1) gesture.current = { travel: 0, pinch: null, multi: false };
    if (pointers.current.size === 2) { gesture.current.multi = true; gesture.current.pinch = spread()?.d ?? null; }
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const now = local(e);
    pointers.current.set(e.pointerId, now);
    if (pointers.current.size >= 2) {
      // Pinch: zoom about the midpoint of the two fingers.
      const s = spread();
      if (s && gesture.current.pinch && s.d > 0) {
        const f = s.d / gesture.current.pinch;
        gesture.current.pinch = s.d;
        setView((v) => zoomAt(panel, v, f, s.mid, aspect));
      }
      return;
    }
    if (gesture.current.multi) return; // the finger left over after a pinch
    const dx = now.x - prev.x, dy = now.y - prev.y;
    gesture.current.travel += Math.abs(dx) + Math.abs(dy);
    setView((v) => panBy(panel, v, dx, dy, aspect));
  };
  const onPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.delete(e.pointerId);
    if (pointers.current.size === 1) gesture.current.pinch = null;
    const g = gesture.current;
    if (pointers.current.size === 0 && e.type === "pointerup" && !g.multi && g.travel < TAP_SLOP) player?.onTogglePlay();
  };
  const onWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.metaKey) setView((v) => zoomAt(panel, v, e.deltaY < 0 ? 1.1 : 1 / 1.1, local(e), aspect));
    else setView((v) => panBy(panel, v, -(e.shiftKey ? e.deltaY : e.deltaX), e.shiftKey ? 0 : -e.deltaY, aspect));
  };

  const toggle = useCallback(() => setView((v) => toggleFit(panel, v, aspect)), [panel, aspect]);
  const zoom = (factor: number) => setView((v) => zoomAt(panel, v, factor, undefined, aspect));
  const go = (dir: "left" | "right" | "up" | "down") => setView((v) => nudge(panel, v, dir, aspect));

  const btn = "grid h-11 min-w-11 shrink-0 place-items-center rounded-lg bg-black/40 px-2 text-white ring-1 ring-white/20 hover:bg-white/20 disabled:opacity-35 disabled:hover:bg-black/40";
  const side = "grid h-12 w-12 place-items-center rounded-full bg-black/55 text-white shadow ring-1 ring-white/25 hover:bg-black/75 disabled:opacity-0";
  const contentStyle: React.CSSProperties = moved
    ? { position: "absolute", left: 0, top: 0, width: size.w, height: size.h, transform: `translate3d(${view.x}px, ${view.y}px, 0)`, willChange: "transform" }
    : { position: "absolute", inset: 0 };
  const shown = scrub ?? player?.time ?? 0;
  const duration = player?.duration ?? 0;

  return (
    <div className="relative flex h-full w-full flex-col bg-black" data-video-view={active ? view.fit : "mini"} data-video-zoom={view.zoom.toFixed(2)}>
      <div ref={panelRef} data-video-window className="relative min-h-0 flex-1 overflow-hidden bg-black">
        <div data-video-content style={contentStyle}>{children}</div>
        {moved && (
          <div
            data-video-drag
            aria-label="Drag to move the video"
            className="absolute inset-0 cursor-grab touch-none select-none active:cursor-grabbing"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerEnd}
            onPointerCancel={onPointerEnd}
            onWheel={onWheel}
          />
        )}
        {moved && (
          <>
            <button type="button" data-video-nudge="left" className={`${side} absolute left-2 top-1/2 z-10 -translate-y-1/2`} aria-label="Show more on the left" disabled={!canNudge(panel, view, "left", aspect)} onClick={() => go("left")}><ChevronLeft className="h-7 w-7" /></button>
            <button type="button" data-video-nudge="right" className={`${side} absolute right-2 top-1/2 z-10 -translate-y-1/2`} aria-label="Show more on the right" disabled={!canNudge(panel, view, "right", aspect)} onClick={() => go("right")}><ChevronRight className="h-7 w-7" /></button>
            {size.h > panel.h + 0.5 && (
              <>
                <button type="button" data-video-nudge="up" className={`${side} absolute left-1/2 top-2 z-10 -translate-x-1/2`} aria-label="Show more above" disabled={!canNudge(panel, view, "up", aspect)} onClick={() => go("up")}><ChevronUp className="h-7 w-7" /></button>
                <button type="button" data-video-nudge="down" className={`${side} absolute left-1/2 z-10 -translate-x-1/2`} style={{ bottom: CONTROL_BAR_PX + 8 }} aria-label="Show more below" disabled={!canNudge(panel, view, "down", aspect)} onClick={() => go("down")}><ChevronDown className="h-7 w-7" /></button>
              </>
            )}
          </>
        )}
      </div>
      {active && (
        // Pinned to the panel like YouTube's own bar: a full-width playhead
        // along the bottom edge with the buttons under it. It never moves
        // with the pan / zoom.
        <div data-video-controls className="absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/85 via-black/60 to-transparent px-2 pb-1 pt-3 text-white">
          {player && (
            <input
              type="range"
              aria-label="Playhead"
              className="block h-5 w-full cursor-pointer accent-red-600"
              min={0}
              max={duration || 1}
              step={0.1}
              value={Math.min(shown, duration || 1)}
              disabled={!duration}
              onChange={(e) => { const t = Number(e.target.value); setScrub(t); player.onSeek(t, false); }}
              onPointerUp={(e) => { player.onSeek(Number((e.target as HTMLInputElement).value), true); setScrub(null); }}
              onKeyUp={(e) => { player.onSeek(Number((e.target as HTMLInputElement).value), true); setScrub(null); }}
            />
          )}
          <div className="flex items-center gap-2">
            {player && (
              <button type="button" className={btn} aria-label={player.playing ? "Pause video" : "Play video"} title={player.playing ? "Pause" : "Play"} onClick={player.onTogglePlay}>
                {player.playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
              </button>
            )}
            {player && <span className="shrink-0 text-sm tabular-nums">{formatTime(shown)} / {duration ? formatTime(duration) : "–:––"}</span>}
            <div className="flex-1" />
            <button type="button" className={`${btn} ${view.fit === "landscape" ? "bg-primary/80 hover:bg-primary" : ""}`} aria-pressed={view.fit === "landscape"}
              aria-label={view.fit === "landscape" ? "Back to Portrait (full height)" : "Landscape (whole video)"}
              title={view.fit === "landscape" ? "Portrait — fill the full height" : "Landscape — the whole video"} onClick={toggle}>
              {view.fit === "landscape" ? <RectangleVertical className="h-5 w-5" /> : <RectangleHorizontal className="h-5 w-5" />}
            </button>
            <button type="button" className={btn} aria-label="Zoom out" title="Zoom out" disabled={view.zoom <= ZOOM_MIN + 1e-3} onClick={() => zoom(1 / ZOOM_STEP)}><ZoomOut className="h-5 w-5" /></button>
            <button type="button" className={btn} aria-label="Zoom in" title="Zoom in" disabled={view.zoom >= ZOOM_MAX - 1e-3} onClick={() => zoom(ZOOM_STEP)}><ZoomIn className="h-5 w-5" /></button>
          </div>
        </div>
      )}
    </div>
  );
}
