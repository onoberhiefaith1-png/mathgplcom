/**
 * NB-9 Phase 3: a YouTube link on an Academia Practice activity.
 * Practice only (never Play), no timeline mapping, no autoplay. The address
 * is normalised with the Course Builder's videoEmbedUrl (media.ts).
 */
import { videoEmbedUrl } from "@/lib/courses/media";

const EMBED = /^https:\/\/www\.youtube\.com\/embed\/([A-Za-z0-9_-]{6,})$/;
const ID = /^[A-Za-z0-9_-]{6,}$/;

/** The YouTube video id in any common link form, or null. */
export function youtubeVideoId(input: string | null | undefined): string | null {
  const raw = (input ?? "").trim();
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, "");
  let id: string | null = null;
  if (host === "youtu.be") id = url.pathname.split("/")[1] ?? null;
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (url.pathname === "/watch") id = url.searchParams.get("v");
    else {
      const m = url.pathname.match(/^\/(?:embed|shorts|live|v)\/([^/?#]+)/);
      id = m?.[1] ?? null;
    }
  }
  return id && ID.test(id) ? id : null;
}

/**
 * The embed address to store for a pasted YouTube link, or null when the
 * text is not a YouTube video. Goes through media.ts's videoEmbedUrl.
 */
export function youtubeEmbedUrl(input: string | null | undefined): string | null {
  const id = youtubeVideoId(input);
  if (!id) return null;
  const embed = videoEmbedUrl(`https://youtu.be/${id}`);
  return EMBED.test(embed) ? embed : null;
}

/** The iframe src: never autoplay; plays inline on phones. */
export function youtubePlayerSrc(embedUrl: string): string {
  const m = embedUrl.match(EMBED);
  if (!m) return "";
  return `https://www.youtube.com/embed/${m[1]}?${new URLSearchParams({ autoplay: "0", playsinline: "1", rel: "0", modestbranding: "1" })}`;
}

/** YouTube is a Practice aid: the Practice page offers it, Play never does. */
export function practiceYoutubeFor(
  activity: { practice_youtube_url?: string | null; practice_video?: unknown } | null | undefined,
  mode: "practice" | "play",
): string | null {
  if (mode !== "practice") return null;
  const kept = (activity?.practice_video as { youtubeUrl?: string | null } | null | undefined)?.youtubeUrl ?? null;
  return youtubeEmbedUrl(activity?.practice_youtube_url ?? kept);
}

/** The saved Practice link, wherever it is kept (column or video settings). */
export function savedPracticeYoutube(activity: { practice_youtube_url?: string | null; practice_video?: unknown } | null | undefined): string | null {
  return practiceYoutubeFor(activity, "practice");
}

/** Routes where the shared player may keep sounding: never inside Play. */
export function youtubeAllowedOn(pathname: string): boolean {
  return !(/^\/game\/play(\/|$)/.test(pathname) || /^\/academia\/adventure(\/|$)/.test(pathname) || /^\/guest\/play(\/|$)/.test(pathname));
}
