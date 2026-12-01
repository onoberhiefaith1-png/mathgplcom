import { useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { useLocation } from "@/lib/router-compat";
import { goBack, LANDING } from "@/lib/nav/navEngine";

/** The Academia student app has its own bottom tabs; the mobile global Back would cover Home. */
export function isAcademiaAppPath(pathname: string): boolean {
  return pathname === "/academia-app" || pathname.startsWith("/academia-app/");
}

/** A page's own Back control (or Exit, which is the Back of a full-screen page). */
const BACK_SELECTOR = [
  "[data-nav-back]",
  'button[aria-label^="Back" i]', 'a[aria-label^="Back" i]',
  'button[aria-label^="Go back" i]', 'a[aria-label^="Go back" i]',
  'button[aria-label^="Exit" i]', 'button[title^="Back" i]',
].join(",");
const BACK_TEXT = /^(←\s*)?(back|go back|exit)\b/i;

const shown = (el: Element) => {
  const r = (el as HTMLElement).getBoundingClientRect?.();
  return !!r && r.width > 0 && r.height > 0;
};

/** True when the page already shows a Back of its own. */
export function pageHasBack(root: ParentNode, visible: (el: Element) => boolean = shown): boolean {
  for (const el of Array.from(root.querySelectorAll(BACK_SELECTOR))) {
    if (!el.closest("[data-global-back]") && visible(el)) return true;
  }
  for (const el of Array.from(root.querySelectorAll("button, a"))) {
    if (el.closest("[data-global-back]")) continue;
    const text = (el.textContent ?? "").trim();
    const arrow = !!el.querySelector("svg.lucide-arrow-left");
    if (((text.length > 0 && text.length <= 24 && BACK_TEXT.test(text)) || (arrow && text.length <= 24)) && visible(el)) return true;
  }
  return false;
}

/**
 * Every page has a Back. Pages that draw their own keep theirs; on any other
 * page (except the building itself) this one appears. It follows the same
 * Back path as every other Back in the app.
 */
export default function GlobalBackButton() {
  const { pathname } = useLocation();
  const [needed, setNeeded] = useState(false);
  const atLanding = pathname === LANDING;
  const onAcademiaApp = isAcademiaAppPath(pathname);

  useEffect(() => {
    if (atLanding || onAcademiaApp || typeof document === "undefined") { setNeeded(false); return; }
    let timer = 0;
    const check = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setNeeded(!pageHasBack(document.body)), 250);
    };
    check();
    const observer = new MutationObserver(check);
    observer.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("resize", check);
    return () => { window.clearTimeout(timer); observer.disconnect(); window.removeEventListener("resize", check); };
  }, [pathname, atLanding, onAcademiaApp]);

  if (atLanding || onAcademiaApp || !needed) return null;
  return (
    <div data-global-back className="fixed left-3 top-3 z-[9998] [@media(pointer:coarse)]:bottom-3 [@media(pointer:coarse)]:top-auto">
      <button
        type="button"
        data-nav-back
        aria-label="Back"
        title="Back"
        onClick={() => goBack()}
        className="inline-flex h-9 items-center gap-1.5 rounded-full border border-foreground/20 bg-background/85 px-3 text-sm font-medium text-foreground/85 shadow-md backdrop-blur transition-colors hover:bg-background hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Back
      </button>
    </div>
  );
}
