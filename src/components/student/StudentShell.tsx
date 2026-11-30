import { useLocation } from "@/lib/router-compat";
import { useEffect, useState, type ReactNode } from "react";
import { useBreakpoint } from "@/hooks/useBreakpoint";
import StudentNav from "./StudentNav";

/**
 * The Student Account shell. It adds the hybrid navigation (bottom bar on
 * phones, rail on tablets, nothing on desktop) and the padding each shape
 * needs, without touching any page's own content or logic.
 *
 * Full-bleed surfaces — the SmartBoard, games and adventure canvases — opt out
 * of the padding so they keep the whole viewport.
 */
const FULL_BLEED = [/\/smartboard(\/|$)/, /\/assessment\/[^/]+/, /\/games\/[^/]+\/play/, /\/game\/[^/]+/, /\/adventures?(\/|$)/];

const StudentShell = ({ children }: { children: ReactNode }) => {
  const bp = useBreakpoint();
  const location = useLocation();
  const fullBleed = FULL_BLEED.some((re) => re.test(location.pathname ?? ""));
  // From 1024px the workspace page draws its own left menu; adding the
  // tablet rail as well showed the menu twice.
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const on = () => setWide(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);

  // ONE element tree for every device shape. Switching between a bare
  // fragment and a wrapper used to unmount and remount the whole page (the
  // live SmartBoard included) whenever the width crossed a breakpoint — on
  // first paint, on rotation, or when a tablet's browser bars resized it.
  const bare = bp === "desktop" || wide;
  return (
    <div
      data-student-shell={bare ? "bare" : bp}
      className={bare ? undefined : "min-h-screen w-full overflow-x-hidden"}
      style={bare ? { display: "contents" } : {
        paddingLeft: bp === "tablet" ? 80 : 0,
        paddingBottom: bp === "phone" && !fullBleed ? "3.5rem" : 0,
      }}
    >
      {children}
      {!bare && !fullBleed ? <StudentNav /> : null}
    </div>
  );
};

export default StudentShell;
