/**
 * NB-9: the shared YouTube player, mounted once in the app root. In split
 * mode it sits exactly over the Practice page's slot; otherwise it is a
 * mini player in the corner. The iframe element is never remounted while
 * the video is open, so closing the split keeps the audio going.
 * No autoplay: the student presses play inside YouTube.
 */
import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { useRouterState } from "@tanstack/react-router";
import { Columns2, X } from "lucide-react";
import { dockMode, youtubeDock } from "@/lib/academia/youtubeDock";
import { practiceLinkKind, practicePlayerSrc, youtubeAllowedOn } from "@/lib/academia/youtubeLink";

type Rect = { top: number; left: number; width: number; height: number };

export default function YouTubeDock() {
  const s = useSyncExternalStore(youtubeDock.subscribe, youtubeDock.get, youtubeDock.get);
  const path = useRouterState({ select: (r) => r.location.pathname });
  const mode = dockMode(s);
  const [rect, setRect] = useState<Rect | null>(null);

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
        {file ? (
          <video key={s.src} src={src} controls playsInline preload="metadata" className="h-full w-full bg-black" title={s.title || "Video"} />
        ) : (
        <iframe
          key={s.src}
          src={src}
          title={s.title || "YouTube video"}
          className="h-full w-full"
          allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
        )}
      </div>
    </div>
  );
}
