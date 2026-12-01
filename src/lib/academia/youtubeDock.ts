/**
 * NB-9: ONE app-level YouTube player. The Practice page lends it a slot
 * (split screen beside the Smartboard); closing the split or leaving the page
 * releases the slot and the same iframe keeps playing as a mini player, so
 * the audio never restarts. Only Close stops it. Play pages stop it.
 */
export interface YouTubeDockState {
  /** Normalised embed address, or null when the player is closed. */
  src: string | null;
  title: string;
  /** Element the player covers in split mode; null = mini player. */
  slot: HTMLElement | null;
  /** The page that can take the player back into its split, if any. */
  reopen: (() => void) | null;
}

const initial: YouTubeDockState = { src: null, title: "", slot: null, reopen: null };
let state: YouTubeDockState = initial;
const listeners = new Set<() => void>();
const set = (patch: Partial<YouTubeDockState>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};

export const youtubeDock = {
  get: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  /** Start (or keep) the player on this video. Same video = no reload. */
  open(src: string, title = "") {
    if (state.src === src) { if (title && title !== state.title) set({ title }); return; }
    set({ src, title });
  },
  attach(slot: HTMLElement, reopen?: () => void) { set({ slot, reopen: reopen ?? state.reopen }); },
  /** Release a slot (split closed / page left). Only the current slot counts. */
  detach(slot: HTMLElement | null) { if (!slot || state.slot === slot) set({ slot: null }); },
  setReopen(reopen: (() => void) | null) { set({ reopen }); },
  close() { set({ ...initial }); },
  /** Tests only. */
  reset() { state = initial; listeners.clear(); },
};

export type YouTubeDockMode = "closed" | "split" | "mini";
export function dockMode(s: Pick<YouTubeDockState, "src" | "slot">): YouTubeDockMode {
  if (!s.src) return "closed";
  return s.slot ? "split" : "mini";
}
