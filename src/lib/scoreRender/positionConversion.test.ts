import { describe, expect, it } from "vitest";
import type { PartData } from "../../../types/docs";
import { DEFAULT_FORMATTING_PROFILE } from "../../../types/formattingProfile";
import { positionConversionParts } from "./positionConversion";
import { resolvePartFormatting } from "./profile";

const part = (name: string, instrument: PartData["instrument"]): PartData => ({
  name, instrument, svg: [{ path: name, url: `/${name}.svg` }], midi: { path: name, url: `/${name}.mid` },
});

describe("positionConversionParts", () => {
  it("targets saved valve parts, preserving the original trumpet assets and all other parts", () => {
    const parts = [
      part("Trompete 1", "trompete pirata"), part("Trompete 2", "trompete"),
      part("Tuba", "tuba eb"), part("Bombardino", "bombardino"),
      part("Trombone", "trombone pirata"), part("Flauta", "flauta"),
    ];
    const catalog = parts.map(({ name }, index) => ({ name, ordinal: index + 1 })).reverse();
    const result = positionConversionParts(parts, catalog, {
      profileVersion: 1,
      cleanup: { staffText: true },
      parts: {
        "Trompete 1": { staffSize: 2.4, fingering: { notation: "file" }, cleanup: { fingerings: false } },
        Bombardino: { fingering: { enabled: false } },
      },
    });
    expect([...result.untouched.values()]).toEqual([parts[1], parts[3], parts[4], parts[5]]);
    expect([...result.legacyTrumpets]).toEqual([[1, parts[0]], [2, parts[1]]]);
    expect(result.choices.map(({ ordinal, fingerings }) => [ordinal, fingerings === true]))
      .toEqual([[1, true], [2, false], [3, true], [4, false], [5, false], [6, false]]);
    expect(resolvePartFormatting(result.profile, { name: "Trompete 1", ordinal: 1 })).toMatchObject({
      staffSize: 2.4,
      fingering: { enabled: true, notation: "positions" },
      cleanup: { fingerings: true, staffText: false },
    });
    expect(resolvePartFormatting(result.profile, { name: "Bombardino", ordinal: 4 }).fingering.enabled).toBe(false);
  });

  it("can distinguish a trombone saved with valve fingerings from a slide part", () => {
    const parts = [part("Pistos", "trombone pirata"), part("Vara", "trombone pirata")];
    const catalog = parts.map(({ name }, index) => ({ name, ordinal: index + 1 }));
    const result = positionConversionParts(parts, catalog, {
      ...DEFAULT_FORMATTING_PROFILE,
      parts: { Pistos: { fingering: { notation: "valves" } } },
    });
    expect([...result.untouched.values()]).toEqual([parts[1]]);
    expect([...result.legacyTrumpets]).toEqual([]);
  });

  it.each([
    { problem: "missing", catalog: [] },
    { problem: "ambiguous", catalog: [{ name: "Trompete", ordinal: 2 }, { name: "Trompete", ordinal: 4 }] },
  ])("refuses to guess when a saved part is $problem", ({ catalog }) => {
    expect(() => positionConversionParts([part("Trompete", "trompete pirata")], catalog, DEFAULT_FORMATTING_PROFILE))
      .toThrow("Não foi possível identificar a parte “Trompete” sem ambiguidade.");
  });
});
