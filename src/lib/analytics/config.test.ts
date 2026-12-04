import { describe, expect, it } from "vitest";
import { parseAnalyticsProviders } from "./config";

describe("parseAnalyticsProviders", () => {
  it("turns nothing on when unset or empty", () => {
    expect(parseAnalyticsProviders(undefined)).toEqual([]);
    expect(parseAnalyticsProviders("")).toEqual([]);
  });

  it("reads one or both providers, in any case and spacing", () => {
    expect(parseAnalyticsProviders("firebase")).toEqual(["firebase"]);
    expect(parseAnalyticsProviders(" Cloudflare , FIREBASE ")).toEqual([
      "firebase",
      "cloudflare",
    ]);
  });

  it("ignores unknown names and repeats", () => {
    expect(parseAnalyticsProviders("true,firebase,firebase,hotjar")).toEqual([
      "firebase",
    ]);
  });
});
