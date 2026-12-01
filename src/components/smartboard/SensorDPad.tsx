// SensorDPad — the permanent Sensor Controller. A fixed viewport
// D-pad (▲ ◀ ● ▶ ▼) that ONLY moves the writing sensor. It never
// changes the active Floating Number line. Rendered via portal at
// bottom-center so it survives any board zoom / filter transforms.
//
// Chrome: no card, no background, no border — the five arrow
// buttons float directly on the screen so the pad blends in.
//
// Auto-hide: after SENSOR_IDLE_MS with no press and no pointer
// activity inside a small hot-zone around the pad, it fades out.
// Any pointer / wheel / touch inside the hot-zone brings it back
// and resets the timer.

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useSmartboardRoot } from "./SmartboardRoot";
import { registerInteractionResetter } from "@/lib/stability/interactionReset";

/** Solid, shaded navigation triangle — reads as a real key, not a thin line. */
const Triangle = ({ dir, color }: { dir: "up" | "down" | "left" | "right"; color: string }) => {
  const points =
    dir === "up" ? "10,3 18,16 2,16"
    : dir === "down" ? "2,4 18,4 10,17"
    : dir === "left" ? "16,2 16,18 3,10"
    : "4,2 17,10 4,18";
  return (
    <svg width="14" height="14" viewBox="0 0 20 20" aria-hidden focusable="false">
      <polygon points={points} fill={color} stroke={color} strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
};


interface Props {
  /** Render the same hold/repeat keys in an embedded practice toolbar. */
  inline?: boolean;
  onUp: () => void;
  onDown: () => void;
  onLeft: () => void;
  onRight: () => void;
  chromeBg: string;
  chromeFg: string;
  chromeBorder: string;
  ink?: string;
  canUp?: boolean;
  canDown?: boolean;
  canLeft?: boolean;
  canRight?: boolean;
  /** CSS bottom offset in px — leave room for the BottomPanel. */
  bottomPx?: number;
  /** Phone/tablet placement: middle-right instead of desktop bottom-centre. */
  touchLayout?: boolean;
  /** Measured phone chrome insets used to keep the movable pad in the canvas. */
  topInsetPx?: number;
  bottomInsetPx?: number;
  /** Hide the up/down keys. Used inside a Game, where the Game Lines own line
   *  navigation and the pad only walks the sensor along the line. */
  horizontalOnly?: boolean;
  /** Premium connected control treatment used by the physical Game surface. */
  gameStyle?: boolean;
  /** Game only: writing-size arrows, bigger under ▲ and smaller under ▼. */
  sizeControl?: { onBigger: () => void; onSmaller: () => void; canBigger: boolean; canSmaller: boolean };
}

const HOLD_DELAY_MS = 350;
const REPEAT_MS = 90;
const SENSOR_IDLE_MS = 50_000;
// Half-width/height of the invisible activity hot-zone centred on the pad.
const HOT_ZONE_HALF = 140;
const DRAG_KEY = "sb.sensorDPad.offset";
/** Page bars the pad must never sit behind (e.g. the test view's
 *  "Viewing: Test · Evaluation · Exit test" bar) carry this attribute. */
export const SENSOR_AVOID_ATTR = "data-sensor-dpad-avoid";
const AVOID_GAP = 8;

/** How far (px) the pad must rise so its bottom clears every avoid bar it
 *  would otherwise overlap. `pad` is the pad's rect WITHOUT any lift. */
export function liftAbove(pad: { left: number; right: number; top: number; bottom: number }, bars: Array<{ left: number; right: number; top: number; bottom: number }>): number {
  let lift = 0;
  for (const bar of bars) {
    const sideBySide = pad.right <= bar.left || pad.left >= bar.right;
    if (sideBySide || pad.top >= bar.bottom) continue;
    lift = Math.max(lift, pad.bottom - (bar.top - AVOID_GAP));
  }
  return Math.max(0, Math.round(lift));
}

export const SensorDPad = ({
  inline = false,
  onUp, onDown, onLeft, onRight,
  chromeBg, chromeFg, chromeBorder, ink,
  canUp = true, canDown = true, canLeft = true, canRight = true,
  bottomPx = 96,
  touchLayout = false,
  topInsetPx = 0,
  bottomInsetPx = 0,
  horizontalOnly = false,
  gameStyle = false,
  sizeControl,
}: Props) => {
  const sbRoot = useSmartboardRoot();
  const holdRef = useRef<{ timer: number | null; interval: number | null }>({ timer: null, interval: null });
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const [visible, setVisible] = useState(true);
  // Drag offset applied on top of the default bottom-centre position. The pad
  // keeps its design and behaviour; only its resting place moves so it can sit
  // under one thumb on a phone. Persisted for the session.
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragRef = useRef<{ startX: number; startY: number; ox: number; oy: number } | null>(null);
  // Extra rise that keeps the pad fully above a page bar (NB-18). Measured,
  // so it holds at every screen size, zoom and after the pad is dragged.
  const [lift, setLift] = useState(0);
  const liftRef = useRef(0);
  useEffect(() => {
    if (inline) return;
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const el = wrapRef.current;
        if (!el) return;
        const r = el.getBoundingClientRect();
        const base = { left: r.left, right: r.right, top: r.top + liftRef.current, bottom: r.bottom + liftRef.current };
        const bars = [...document.querySelectorAll(`[${SENSOR_AVOID_ATTR}]`)].map((b) => b.getBoundingClientRect()).filter((b) => b.width && b.height);
        const next = liftAbove(base, bars);
        if (next !== liftRef.current) { liftRef.current = next; setLift(next); }
      });
    };
    measure();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    if (ro) {
      if (wrapRef.current) ro.observe(wrapRef.current);
      document.querySelectorAll(`[${SENSOR_AVOID_ATTR}]`).forEach((b) => ro.observe(b));
      if (sbRoot) ro.observe(sbRoot);
    }
    window.addEventListener("resize", measure);
    const late = window.setTimeout(measure, 400); // the page bar may mount after the board
    return () => { cancelAnimationFrame(frame); ro?.disconnect(); window.removeEventListener("resize", measure); window.clearTimeout(late); };
  }, [inline, sbRoot, offset.x, offset.y, bottomPx, touchLayout]);

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(DRAG_KEY);
      if (raw) {
        const p = JSON.parse(raw) as { x?: number; y?: number };
        setOffset({ x: Number(p.x) || 0, y: Number(p.y) || 0 });
      }
    } catch { /* ignore */ }
  }, []);

  const clearHold = useCallback(() => {
    if (holdRef.current.timer != null) window.clearTimeout(holdRef.current.timer);
    if (holdRef.current.interval != null) window.clearInterval(holdRef.current.interval);
    holdRef.current = { timer: null, interval: null };
  }, []);

  const kickIdle = useCallback(() => {
    if (idleTimerRef.current != null) window.clearTimeout(idleTimerRef.current);
    idleTimerRef.current = window.setTimeout(() => setVisible(false), SENSOR_IDLE_MS);
  }, []);

  // Kick the idle timer whenever the pad becomes visible.
  useEffect(() => {
    if (visible) kickIdle();
    return () => {
      if (idleTimerRef.current != null) window.clearTimeout(idleTimerRef.current);
    };
  }, [visible, kickIdle]);

  // Window-level activity listener. Revive + reset only when the pointer
  // is inside the pad's local hot-zone, so ordinary writing on the far
  // side of the board doesn't keep it awake forever.
  useEffect(() => {
    const inHotZone = (x: number, y: number) => {
      const el = wrapRef.current;
      if (!el) return false;
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      return (
        Math.abs(x - cx) <= HOT_ZONE_HALF + r.width / 2 &&
        Math.abs(y - cy) <= HOT_ZONE_HALF + r.height / 2
      );
    };
    const onPointer = (e: PointerEvent | MouseEvent | WheelEvent) => {
      if (!inHotZone(e.clientX, e.clientY)) return;
      setVisible(true);
      kickIdle();
    };
    const onTouch = (e: TouchEvent) => {
      const t = e.touches[0] ?? e.changedTouches[0];
      if (!t) return;
      if (!inHotZone(t.clientX, t.clientY)) return;
      setVisible(true);
      kickIdle();
    };
    window.addEventListener("pointermove", onPointer, { passive: true });
    window.addEventListener("pointerdown", onPointer, { passive: true });
    window.addEventListener("wheel", onPointer, { passive: true });
    window.addEventListener("touchmove", onTouch, { passive: true });
    return () => {
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("wheel", onPointer);
      window.removeEventListener("touchmove", onTouch);
    };
  }, [kickIdle]);

  useEffect(() => () => clearHold(), [clearHold]);

  useEffect(
    () => registerInteractionResetter(() => {
      dragRef.current = null;
      clearHold();
    }),
    [clearHold],
  );

  const startHold = useCallback((fn: () => void) => {
    fn();
    kickIdle();
    setVisible(true);
    clearHold();
    holdRef.current.timer = window.setTimeout(() => {
      holdRef.current.interval = window.setInterval(() => { fn(); kickIdle(); }, REPEAT_MS);
    }, HOLD_DELAY_MS);
  }, [clearHold, kickIdle]);

  const btn = (
    enabled: boolean,
    fn: () => void,
    icon: React.ReactNode,
    label: string,
  ) => (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={!enabled}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (!enabled) return;
        (e.currentTarget as HTMLButtonElement).setPointerCapture?.(e.pointerId);
        startHold(fn);
      }}
      onPointerUp={(e) => { e.stopPropagation(); clearHold(); }}
      onPointerCancel={() => clearHold()}
      onPointerLeave={() => clearHold()}
      className="sensor-dpad-key grid place-items-center rounded-full transition-all"
      data-game-key={gameStyle || undefined}
      style={{
        width: inline ? 40 : gameStyle ? 36 : 27, height: inline ? 36 : gameStyle ? 36 : 27,
        background: gameStyle ? undefined : `${chromeBg}`,
        color: chromeFg,
        border: gameStyle ? undefined : `1px solid ${chromeBorder}`,
        boxShadow: gameStyle ? undefined : "0 1px 4px rgba(0,0,0,0.08)",
        opacity: enabled ? (gameStyle ? 1 : 0.7) : (gameStyle ? 0.34 : 0.22),
        cursor: "default",
      }}
    >
      {icon}
    </button>
  );

  const sizeKey = (enabled: boolean, fn: () => void, dir: "up" | "down", label: string) => (
    <div className="col-span-3 grid place-items-center">
      <button
        type="button"
        aria-label={label}
        title={label}
        disabled={!enabled}
        data-game-size-key={dir}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => { e.stopPropagation(); if (enabled) { fn(); kickIdle(); setVisible(true); } }}
        className="sensor-dpad-size grid h-4 w-7 place-items-center rounded-full border border-border bg-background/85 text-foreground shadow-sm transition-opacity disabled:opacity-35"
      >
        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden focusable="false">
          <path d={dir === "up" ? "M3 9 L7 5 L11 9" : "M3 5 L7 9 L11 5"} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    </div>
  );
  const key = gameStyle ? "36px" : "27px";
  const rowsTemplate = horizontalOnly
    ? key
    : sizeControl
      ? `${key} 18px ${key} ${key} 18px`
      : `${key} ${key} ${key}`;

  if (inline) return (
    <div ref={wrapRef} aria-label="Sensor controller" className="flex items-center justify-center gap-2">
      {btn(canUp, onUp, <Triangle dir="up" color={ink ?? chromeFg} />, "Sensor up")}
      {btn(canLeft, onLeft, <Triangle dir="left" color={ink ?? chromeFg} />, "Sensor left")}
      {btn(canRight, onRight, <Triangle dir="right" color={ink ?? chromeFg} />, "Sensor right")}
      {btn(canDown, onDown, <Triangle dir="down" color={ink ?? chromeFg} />, "Sensor down")}
    </div>
  );

  const dpad = (
    <div
      ref={wrapRef}
      data-sb-chrome
      data-sb-sensor-dpad
      data-game-style={gameStyle || undefined}
      aria-label="Sensor controller"
      data-sensor-dpad-lift={lift || undefined}
      className="absolute z-40"
      style={{
        ...(touchLayout
          ? { right: 8, top: "50%", transform: `translateY(-50%) translate(${offset.x}px, ${offset.y - lift}px)` }
          : { left: "50%", bottom: bottomPx, transform: `translateX(-50%) translate(${offset.x}px, ${offset.y - lift}px)` }),
        userSelect: "none",
        pointerEvents: visible ? "auto" : "none",
        opacity: visible ? 1 : 0,
        transition: "opacity 250ms ease",
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        className="sensor-dpad-grid grid gap-0.5"
        style={{
          gridTemplateColumns: `${key} ${key} ${key}`,
          gridTemplateRows: rowsTemplate,
          background: "transparent",
        }}
      >
        {!horizontalOnly && (
          <>
            <div />
            <div className="grid place-items-center">
              {btn(canUp, onUp, <Triangle dir="up" color={ink ?? chromeFg} />, "Sensor up")}
            </div>
            <div />
            {sizeControl ? sizeKey(sizeControl.canBigger, sizeControl.onBigger, "up", "Bigger writing") : null}
          </>
        )}
        <div className="grid place-items-center">
          {btn(canLeft, onLeft, <Triangle dir="left" color={ink ?? chromeFg} />, "Sensor left")}
        </div>
        <div
          role="button"
          tabIndex={-1}
          aria-label="Drag sensor controller"
          title="Drag to move"
          className="sensor-dpad-center grid place-items-center"
          style={{ opacity: gameStyle ? 1 : 0.35, touchAction: "none", cursor: "default" }}
          onPointerDown={(e) => {
            e.stopPropagation();
            e.preventDefault();
            (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
            dragRef.current = { startX: e.clientX, startY: e.clientY, ox: offset.x, oy: offset.y };
            setVisible(true);
            kickIdle();
          }}
          onPointerMove={(e) => {
            const d = dragRef.current;
            if (!d) return;
            const root = sbRoot?.getBoundingClientRect();
            const width = root?.width ?? window.innerWidth;
            const height = root?.height ?? window.innerHeight;
            const nextX = d.ox + (e.clientX - d.startX);
            const nextY = d.oy + (e.clientY - d.startY);
            const x = touchLayout
              ? Math.max(-(width - 140), Math.min(0, nextX))
              : Math.max(-(width / 2 - 70), Math.min(width / 2 - 70, nextX));
            const padHalf = Math.max(62, (wrapRef.current?.offsetHeight ?? 124) / 2);
            const centre = height / 2;
            const minY = topInsetPx + padHalf - centre;
            const maxY = centre - bottomInsetPx - padHalf;
            const y = Math.max(minY, Math.min(maxY, nextY));
            setOffset({ x, y });
            kickIdle();
          }}
          onPointerUp={(e) => {
            dragRef.current = null;
            (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
            try { sessionStorage.setItem(DRAG_KEY, JSON.stringify(offset)); } catch { /* ignore */ }
          }}
          onPointerCancel={(e) => {
            dragRef.current = null;
            try {
              (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
            } catch {
              // Global recovery may already have released it.
            }
          }}
        >
          <span
            className="sensor-dpad-mark"
            style={{
              width: gameStyle ? 22 : 6, height: gameStyle ? 28 : 6,
              borderRadius: gameStyle ? 3 : "50%",
              background: gameStyle ? undefined : (ink ?? chromeFg),
            }}
          />
        </div>
        <div className="grid place-items-center">
          {btn(canRight, onRight, <Triangle dir="right" color={ink ?? chromeFg} />, "Sensor right")}
        </div>
        {!horizontalOnly && (
          <>
            <div />
            <div className="grid place-items-center">
              {btn(canDown, onDown, <Triangle dir="down" color={ink ?? chromeFg} />, "Sensor down")}
            </div>
            <div />
            {sizeControl ? sizeKey(sizeControl.canSmaller, sizeControl.onSmaller, "down", "Smaller writing") : null}
          </>
        )}
      </div>
    </div>
  );

  if (typeof document === "undefined") return null;
  return createPortal(dpad, sbRoot ?? document.body);
};

export default SensorDPad;
