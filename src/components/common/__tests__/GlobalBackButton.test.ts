// @vitest-environment jsdom
// NB-8: every page has a Back — the global one appears only where the page has none.
import { describe, expect, it } from "vitest";
import { isAcademiaAppPath, pageHasBack } from "../GlobalBackButton";

const page = (html: string) => { const d = document.createElement("div"); d.innerHTML = html; return d; };
const visible = () => true;

describe("pageHasBack (NB-8)", () => {
  it("sees a page's own Back controls", () => {
    expect(pageHasBack(page('<button aria-label="Back"></button>'), visible)).toBe(true);
    expect(pageHasBack(page("<button>← Back</button>"), visible)).toBe(true);
    expect(pageHasBack(page('<a href="/x"><svg class="lucide lucide-arrow-left"></svg> Lesson notes</a>'), visible)).toBe(true);
    expect(pageHasBack(page("<button>Exit</button>"), visible)).toBe(true);
    expect(pageHasBack(page('<div data-nav-back></div>'), visible)).toBe(true);
  });
  it("ignores itself and unrelated buttons", () => {
    expect(pageHasBack(page('<div data-global-back><button aria-label="Back">Back</button></div><button>Save</button>'), visible)).toBe(false);
    expect(pageHasBack(page("<button>Background colour</button>"), visible)).toBe(false);
  });
});

describe("isAcademiaAppPath", () => {
  it("hides the global Back on the Academia student app only", () => {
    expect(isAcademiaAppPath("/academia-app")).toBe(true);
    expect(isAcademiaAppPath("/academia-app/")).toBe(true);
    expect(isAcademiaAppPath("/school/academia")).toBe(false);
    expect(isAcademiaAppPath("/")).toBe(false);
    expect(isAcademiaAppPath("/lesson-notes")).toBe(false);
  });
});
