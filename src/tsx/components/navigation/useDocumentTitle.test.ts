import { describe, expect, it } from "vitest";
import { documentTitle } from "./useDocumentTitle";

describe("documentTitle", () => {
  it("lists the parts, most specific first, then the site", () => {
    expect(documentTitle("Carnaval 2027", "Carnaval BH")).toBe(
      "Carnaval 2027 · Carnaval BH · cadern.in",
    );
  });

  it("leaves out parts that are missing or blank", () => {
    expect(documentTitle(undefined, "Carnaval BH", null, " ")).toBe("Carnaval BH · cadern.in");
  });

  it("is the site name alone without parts", () => {
    expect(documentTitle()).toBe("cadern.in");
  });
});
