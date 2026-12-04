import { describe, expect, it } from "vitest";
import {
  PRINT_MAX_PX,
  WEB_MAX_PX,
  coverExtension,
  fitWithin,
  printsAtA4,
} from "./coverImages";

describe("fitWithin", () => {
  it("scales a large landscape cover down to A4 at 300 dpi", () => {
    expect(fitWithin({ width: 4961, height: 3583 }, PRINT_MAX_PX))
      .toEqual({ width: 3434, height: 2480 });
  });

  it("fits a portrait image in the box turned upright", () => {
    expect(fitWithin({ width: 3000, height: 6000 }, PRINT_MAX_PX))
      .toEqual({ width: 1754, height: 3508 });
  });

  it("never enlarges a smaller image", () => {
    expect(fitWithin({ width: 2126, height: 1535 }, PRINT_MAX_PX))
      .toEqual({ width: 2126, height: 1535 });
  });

  it("makes the web copy at most 1070 × 770", () => {
    expect(fitWithin({ width: 2126, height: 1535 }, WEB_MAX_PX))
      .toEqual({ width: 1066, height: 770 });
    expect(fitWithin({ width: 607, height: 669 }, WEB_MAX_PX))
      .toEqual({ width: 607, height: 669 });
  });
});

describe("printsAtA4", () => {
  it("accepts an image that reaches A4 at 300 dpi on one side", () => {
    expect(printsAtA4({ width: 3434, height: 2480 })).toBe(true);
    expect(printsAtA4({ width: 3508, height: 2000 })).toBe(true);
    expect(printsAtA4({ width: 2480, height: 3508 })).toBe(true);
  });

  it("rejects an image smaller than A4 at 300 dpi on both sides", () => {
    expect(printsAtA4({ width: 2126, height: 1535 })).toBe(false);
    expect(printsAtA4({ width: 3507, height: 2479 })).toBe(false);
  });
});

describe("coverExtension", () => {
  it("names each type's file", () => {
    expect(coverExtension("image/png")).toBe("png");
    expect(coverExtension("image/webp")).toBe("webp");
    expect(coverExtension("image/jpeg")).toBe("jpg");
  });
});
