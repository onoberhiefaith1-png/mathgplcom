import { afterEach, describe, expect, it, vi } from "vitest";
import { act, useEffect } from "react";
import { setupDom } from "@/test/domRender";

const bp = vi.hoisted(() => ({ value: "desktop" as "phone" | "tablet" | "desktop" }));
vi.mock("@/hooks/useBreakpoint", () => ({ useBreakpoint: () => bp.value }));
vi.mock("@/lib/router-compat", () => ({ useLocation: () => ({ pathname: "/student/class/c1/smartboard" }) }));
vi.mock("../StudentNav", () => ({ default: () => <nav /> }));

let dom: ReturnType<typeof setupDom>;
afterEach(async () => { await dom.cleanup(); });

describe("StudentShell keeps the page mounted across device shapes", () => {
  it("crossing a breakpoint never remounts the page (the live SmartBoard)", async () => {
    dom = setupDom();
    Object.defineProperty(window, "matchMedia", { configurable: true, value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) });
    let mounts = 0;
    const Page = () => { useEffect(() => { mounts += 1; }, []); return <div data-testid="page" />; };
    const StudentShell = (await import("../StudentShell")).default;
    for (const value of ["desktop", "tablet", "phone", "desktop", "tablet"] as const) {
      bp.value = value;
      await dom.render(<StudentShell><Page /></StudentShell>);
      await act(async () => {});
    }
    expect(mounts).toBe(1);
  });
});
