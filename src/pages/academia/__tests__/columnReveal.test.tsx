// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { setupDom } from "@/test/domRender";

vi.mock("@/components/accounts/SchoolShell", () => ({ default: () => null }));
vi.mock("@/components/academia/AcademiaHeader", () => ({
  default: () => null,
}));
vi.mock("@/components/academia/AcademiaCatalogRowMenu", () => ({
  AcademiaCatalogRowMenu: () => null,
}));
vi.mock("@/hooks/useAcademiaDrillTrail", () => ({
  useAcademiaDrillTrail: () => ({}),
}));
vi.mock("@/lib/accounts/useAccount", () => ({ useAccount: () => ({}) }));
vi.mock("@/lib/accounts/schoolDirectory", () => ({
  fetchSchoolTeachers: async () => [],
}));
vi.mock("@/lib/academia/api", () => ({}));
vi.mock("@/lib/router-compat", () => ({ useNavigate: () => () => {} }));

import { Column } from "../SchoolAcademiaPage";
import { markColumnPick, revealColumn } from "@/lib/academia/columnReveal";

let dom: ReturnType<typeof setupDom> | null = null;
afterEach(async () => {
  await dom?.cleanup();
  dom = null;
});

/** Place an element's box in the viewport (jsdom has no layout). */
const at = (el: Element, top: number, height = 40) => {
  (el as HTMLElement).getBoundingClientRect = () =>
    ({
      top,
      bottom: top + height,
      left: 0,
      right: 300,
      width: 300,
      height,
      x: 0,
      y: top,
      toJSON() {},
    }) as DOMRect;
};

function section(rowTop: number) {
  const el = document.createElement("section");
  const row = document.createElement("div");
  row.setAttribute("data-column-row", "");
  el.append(row);
  document.body.append(el);
  at(el, rowTop - 50, 400);
  at(row, rowTop);
  el.scrollIntoView = vi.fn();
  return el;
}

describe("Academia catalog: next level comes into view", () => {
  it("scrolls the next column into view when it is below the fold on a phone", () => {
    dom = setupDom();
    vi.stubGlobal("innerHeight", 844);
    Object.defineProperty(window, "innerHeight", {
      value: 844,
      configurable: true,
    });
    markColumnPick(1000);
    const below = section(1300);
    expect(revealColumn(below, 1500)).toBe(true);
    expect(below.scrollIntoView).toHaveBeenCalledWith({
      behavior: "smooth",
      block: "start",
    });
  });

  it("leaves the page alone when the next column is already readable (side by side)", () => {
    dom = setupDom();
    Object.defineProperty(window, "innerHeight", {
      value: 768,
      configurable: true,
    });
    markColumnPick(1000);
    const visible = section(339);
    expect(revealColumn(visible, 1500)).toBe(false);
    expect(visible.scrollIntoView).not.toHaveBeenCalled();
  });

  it("never moves the page for a trail restored on load (no recent pick)", () => {
    dom = setupDom();
    Object.defineProperty(window, "innerHeight", {
      value: 844,
      configurable: true,
    });
    markColumnPick(1000);
    const below = section(1300);
    expect(revealColumn(below, 1000 + 60_000)).toBe(false);
    expect(below.scrollIntoView).not.toHaveBeenCalled();
  });

  it("a Column reveals itself once its rows arrive after a pick one level up", async () => {
    dom = setupDom();
    Object.defineProperty(window, "innerHeight", {
      value: 844,
      configurable: true,
    });
    const spy = vi.fn();
    (window.HTMLElement.prototype as HTMLElement).scrollIntoView = spy;
    const view = (
      reveal: string | null,
      items: { id: string; name: string }[],
    ) => (
      <Column
        title="Subjects"
        items={items}
        selected={null}
        reveal={reveal}
        empty="Choose a Class first."
      />
    );
    await dom.render(view(null, []));
    // The teacher picks a class (in the Classes column) ...
    markColumnPick();
    await dom.render(view("class-1", []));
    expect(spy).not.toHaveBeenCalled(); // rows not loaded yet
    // ... and the Subjects arrive, laid out below the fold.
    const proto = window.HTMLElement.prototype as HTMLElement;
    const original = proto.getBoundingClientRect;
    proto.getBoundingClientRect = () =>
      ({
        top: 1200,
        bottom: 1240,
        left: 0,
        right: 0,
        width: 0,
        height: 40,
        x: 0,
        y: 1200,
        toJSON() {},
      }) as DOMRect;
    await act(async () => {
      await dom!.render(view("class-1", [{ id: "s1", name: "Mathematics" }]));
    });
    proto.getBoundingClientRect = original;
    expect(spy).toHaveBeenCalledTimes(1);
    // Re-rendering the same pick does not scroll again.
    await dom.render(
      view("class-1", [
        { id: "s1", name: "Mathematics" },
        { id: "s2", name: "Physics" },
      ]),
    );
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
