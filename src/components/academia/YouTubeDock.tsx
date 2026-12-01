/**
 * NB-9: the shared YouTube player, mounted once in the app root. In split
 * mode it sits exactly over the Practice page's slot; otherwise it is a
 * mini player in the corner. The iframe element is never remounted while
 * the video is open, so closing the split keeps the audio going.
 * No autoplay: the student presses play inside YouTube.
 * NB-20: in the split the player sits in a pan / zoom window (Portrait by
 * default, one Landscape toggle, pinch / ± zoom, drag) with its own control
 * bar pinned to the panel — the same iframe, only moved, never reloaded.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouterState } from "@tanstack/react-router";
import { Columns2, X } from "lucide-react";
import { dockMode, youtubeDock } from "@/lib/academia/youtubeDock";
import VideoPanZoom, { type VideoPlayerControls } from "@/components/academia/VideoPanZoom";
import { practiceLinkKind, practicePlayerSrc, youtubeAllowedOn } from "@/lib/academia/youtubeLink";

type Rect = { top: number; left: number; width: number; height: number };

export default function YouTubeDock() {
  const s = useSyncExternalStore(youtubeDock.subscribe, youtubeDock.get, youtubeDock.get);
  const path = useRouterState({ select: (r) => r.location.pathname });
  const mode = dockMode(s);
  const [rect, setRect] = useState<Rect | null>(null);

  // NB-20: play / pause from the page (the drag layer covers the player).
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const fileRef = useRef<HTMLVideoElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const kind = s.src ? practiceLinkKind(s.src) : null;
  useEffect(() => { setPlaying(false); setTime(0); setDuration(0); }, [s.src]);
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (!frameRef.current || e.source !== frameRef.current.contentWindow) return;
      let data: unknown = e.data;
      if (typeof data === "string") { try { data = JSON.parse(data); } catch { return; } }
      const d = data as { event?: string; info?: unknown; data?: { seconds?: number; duration?: number } } | null;
      if (!d) return;
      // YouTube: 1 playing, 3 buffering; anything else is stopped.
      const info = (d.event === "infoDelivery" || d.event === "initialDelivery" ? d.info : null) as { playerState?: number; currentTime?: number; duration?: number } | null;
      const yt = d.event === "onStateChange" ? d.info : info?.playerState;
      if (typeof yt === "number") setPlaying(yt === 1 || yt === 3);
      if (typeof info?.currentTime === "number") setTime(info.currentTime);
      if (typeof info?.duration === "number" && info.duration > 0) setDuration(info.duration);
      // Vimeo
      if (d.event === "play" || d.event === "playing") setPlaying(true);
      if (d.event === "pause" || d.event === "ended") setPlaying(false);
      if (d.event === "playProgress" || d.event === "timeupdate") {
        if (typeof d.data?.seconds === "number") setTime(d.data.seconds);
        if (typeof d.data?.duration === "number" && d.data.duration > 0) setDuration(d.data.duration);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);
  const post = useCallback((msg: object, origin: string) => {
    frameRef.current?.contentWindow?.postMessage(JSON.stringify(msg), origin);
  }, []);
  const onFrameLoad = useCallback(() => {
    if (kind === "youtube") {
      post({ event: "listening", id: 1, channel: "widget" }, "https://www.youtube.com");
      post({ event: "command", func: "addEventListener", args: ["onStateChange"] }, "https://www.youtube.com");
    } else if (kind === "vimeo") {
      for (const ev of ["play", "pause", "ended", "playProgress"]) post({ method: "addEventListener", value: ev }, "https://player.vimeo.com");
    }
  }, [kind, post]);
  const togglePlay = useCallback(() => {
    const next = !playing;
    if (kind === "file") { const v = fileRef.current; if (v) void (next ? v.play() : (v.pause(), Promise.resolve())); return; }
    if (kind === "youtube") post({ event: "command", func: next ? "playVideo" : "pauseVideo", args: [] }, "https://www.youtube.com");
    if (kind === "vimeo") post({ method: next ? "play" : "pause" }, "https://player.vimeo.com");
    setPlaying(next);
  }, [playing, kind, post]);
  const seek = useCallback((t: number, final: boolean) => {
    setTime(t);
    if (kind === "file") { if (fileRef.current) fileRef.current.currentTime = t; return; }
    if (kind === "youtube") post({ event: "command", func: "seekTo", args: [t, final] }, "https://www.youtube.com");
    if (kind === "vimeo" && final) post({ method: "setCurrentTime", value: t }, "https://player.vimeo.com");
  }, [kind, post]);
  const player: VideoPlayerControls = { playing, time, duration, onTogglePlay: togglePlay, onSeek: seek };

  // Practice only: entering a Play page stops the video.
  useEffect(() => { if (s.src && !youtubeAllowedOn(path)) youtubeDock.close(); }, [path, s.src]);

  useLayoutEffect(() => {
    const slot = s.slot;
    if (!slot) { setRect(null); return; }
    const measure = () => {
      if (!slot.isConnected) { youtubeDock.detach(slot); return; }
      const r = slot.getBoundingClientRect();
      setRect({ top: r.top, left: r.left, width: r.width, height: r.height });
    };
    measure();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    ro?.observe(slot);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    document.addEventListener("fullscreenchange", measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
      document.removeEventListener("fullscreenchange", measure);
    };
  }, [s.slot]);

  if (mode === "closed" || !s.src) return null;
  const src = practicePlayerSrc(s.src);
  const file = practiceLinkKind(s.src) === "file";
  if (!src) return null;
  const split = mode === "split" && rect;
  const style: React.CSSProperties = split
    ? { position: "fixed", top: rect.top, left: rect.left, width: rect.width, height: rect.height, zIndex: 65 }
    : { position: "fixed", right: 16, bottom: 64, width: "min(340px, calc(100vw - 32px))", zIndex: 90 };

  return (
    <div style={style} data-testid="youtube-dock" data-mode={split ? "split" : "mini"}
      className={split ? "flex flex-col bg-black" : "flex flex-col overflow-hidden rounded-xl border border-border bg-black shadow-2xl"}>
      {!split && (
        <div className="flex items-center gap-1 bg-background/95 px-2 py-1 text-xs text-foreground">
          <span className="min-w-0 flex-1 truncate font-medium">{s.title || "Video"}</span>
          {s.reopen && (
            <button type="button" aria-label="Show beside the Smartboard" title="Show beside the Smartboard" onClick={() => s.reopen?.()}
              className="grid h-7 w-7 place-items-center rounded hover:bg-muted"><Columns2 className="h-4 w-4" /></button>
          )}
          <button type="button" aria-label="Close video" title="Close video" onClick={() => youtubeDock.close()}
            className="grid h-7 w-7 place-items-center rounded hover:bg-muted"><X className="h-4 w-4" /></button>
        </div>
      )}
      <div className={split ? "min-h-0 flex-1" : "aspect-video w-full"}>
        <VideoPanZoom active={Boolean(split)} player={player}>
        {file ? (
          <video key={s.src} ref={fileRef} src={src} controls playsInline preload="metadata" className="h-full w-full bg-black" title={s.title || "Video"}
            onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
            onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
            onDurationChange={(e) => { const d = e.currentTarget.duration; if (Number.isFinite(d)) setDuration(d); }} />
        ) : (
        <iframe
          key={s.src}
          ref={frameRef}
          onLoad={onFrameLoad}
          src={src}
          title={s.title || "YouTube video"}
          className="h-full w-full"
          allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
        )}
        </VideoPanZoom>
      </div>
    </div>
  );
}
