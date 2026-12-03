import { describe, expect, it } from "vitest";
import { clickParams, pageRoute, pageViewParams } from "./events";

// Clicks on real elements are covered by the Components/ClickTracking stories.

describe("pageRoute", () => {
  it("names static pages by their path", () => {
    expect(pageRoute("/")).toBe("/");
    expect(pageRoute("/montar")).toBe("/montar");
    expect(pageRoute("/partituras/abc")).toBe("/partituras/:scoreId");
  });

  it("groups project and songbook pages by pattern", () => {
    expect(pageRoute("/bloco-x")).toBe("/:slug");
    expect(pageRoute("/bloco-x/carnaval")).toBe("/:slug/:songbookSlug");
    expect(pageRoute("/bloco-x/carnaval/gerenciar")).toBe(
      "/:slug/:songbookSlug/gerenciar",
    );
  });

  it("reports unknown paths as not found", () => {
    expect(pageRoute("/a/b/c/d/e/f")).toBe("(not found)");
  });
});

describe("pageViewParams", () => {
  it("cuts long values to GA4's 100 characters", () => {
    const params = pageViewParams(`/${"a".repeat(150)}`, "t".repeat(150));
    expect(params.page_path).toHaveLength(100);
    expect(params.page_title).toHaveLength(100);
    expect(params.page_route).toBe("/:slug");
  });
});

describe("clickParams", () => {
  it("ignores targets that aren't elements", () => {
    const location = { origin: "https://cadern.in", pathname: "/" };
    expect(clickParams(null, location)).toBeNull();
    expect(clickParams({} as EventTarget, location)).toBeNull();
  });
});
