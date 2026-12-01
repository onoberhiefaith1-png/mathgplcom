import { JSDOM } from "jsdom";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

const sceneProps: Array<Record<string, unknown>> = [];
vi.mock("@/components/adventure/RotatingAdventureScene", () => ({
  RotatingAdventureScene: (props: Record<string, unknown>) => { sceneProps.push(props); return <div data-testid="scene" />; },
}));
vi.mock("@/lib/router-compat", () => ({
  Link: ({ to, children, ...rest }: any) => <a href={to} {...rest}>{children}</a>,
}));
vi.mock("@/components/academy/AcademyTopBar", () => ({ default: () => null }));
vi.mock("@/components/homepage/DashboardEntryCard", () => ({ default: () => null }));
vi.mock("@/components/homepage/HomepageSettingsButton", () => ({ default: () => null }));
vi.mock("@/components/theme/ThemeModeButton", () => ({ ThemeModeButton: () => null }));
vi.mock("@/components/common/LegalLinkStrip", () => ({ default: () => null }));
vi.mock("@/components/plans/PlanInviteBanner", () => ({ default: () => null }));
vi.mock("@/lib/accounts/useAccount", () => ({ useAccount: () => ({ role: "teacher", roles: ["teacher"], isPlatformOwner: false }) }));
vi.mock("@/lib/auth/AuthProvider", () => ({ useAuth: () => ({ user: { id: "u1" }, ready: true }) }));
vi.mock("@/lib/auth/signOutEverywhere", () => ({ useSignOut: () => async () => {} }));
vi.mock("@/lib/homepage/useBuildingContext", () => ({ useBuildingContext: () => ({ configMode: "account" }) }));
vi.mock("@/lib/homepage/useResolvedBuilding", () => ({ useResolvedBuilding: () => ({ ready: true, config: {}, slotVersion: 1, adsEnabled: false, isAdmin: false, canChange: false }) }));

it("front page: the building is scenery; only the Enter the Academy button opens it", async () => {
  const dom = new JSDOM("<!doctype html><body></body>");
  for (const key of ["window", "document", "navigator", "HTMLElement", "Node"]) vi.stubGlobal(key, (dom.window as any)[key]);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const { default: Index } = await import("@/pages/Index");
  const host = document.createElement("div"), root = createRoot(host);
  try {
    await act(async () => root.render(<Index />));
    // Clicks and taps on the building do nothing: it is not interactive and has no route.
    expect(sceneProps.at(-1)?.interactive).toBe(false);
    expect(sceneProps.at(-1)?.routeFor).toBeUndefined();
    const button = host.querySelector('[data-testid="open-building"]')!;
    expect(button.tagName).toBe("A");
    expect(button.getAttribute("href")).toBe("/academy");
    expect(button.getAttribute("aria-label")).toBe("Enter the Academy");
  } finally { await act(async () => root.unmount()); vi.unstubAllGlobals(); }
});
