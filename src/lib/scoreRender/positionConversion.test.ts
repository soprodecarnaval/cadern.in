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
    expect([...result.untouched.values()]).toEqual([parts[3], parts[4], parts[5]]);
    expect([...result.legacyTrumpets]).toEqual([[1, parts[0]], [2, parts[1]]]);
    expect(result.choices.map(({ ordinal, fingerings }) => [ordinal, fingerings === true]))
      .toEqual([[1, true], [2, true], [3, true], [4, false], [5, false], [6, false]]);
    expect(resolvePartFormatting(result.profile, { name: "Trompete 1", ordinal: 1 })).toMatchObject({
      staffSize: 2.4,
      fingering: { enabled: true, notation: "positions" },
      cleanup: { fingerings: true, staffText: false, fingeringText: true },
    });
    expect(resolvePartFormatting(result.profile, { name: "Bombardino", ordinal: 4 }).fingering.enabled).toBe(false);
  });

  it("keeps parts already on positions or without a pirata, and never saves them as the old one", () => {
    const parts = [
      { ...part("Trompete 1", "trompete pirata"), fingeringNotation: "positions" as const },
      { ...part("Trompete 2", "trompete"), fingeringNotation: "none" as const },
      { ...part("Trompete 3", "trompete pirata"), fingeringNotation: "valves" as const },
    ];
    const catalog = parts.map(({ name }, index) => ({ name, ordinal: index + 1 }));
    const result = positionConversionParts(parts, catalog, DEFAULT_FORMATTING_PROFILE);
    expect([...result.untouched.values()]).toEqual([parts[0], parts[1]]);
    expect([...result.legacyTrumpets]).toEqual([[3, parts[2]]]);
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
  ])("refuses to guess when a part to convert is $problem", ({ catalog }) => {
    expect(() => positionConversionParts([part("Trompete", "trompete pirata")], catalog, DEFAULT_FORMATTING_PROFILE))
      .toThrow("Não foi possível identificar a parte “Trompete” sem ambiguidade.");
  });

  const catalogPart = (ordinal: number, name: string, id: string) =>
    ({ ordinal, name, instruments: [{ id, soundId: null, longName: name, shortName: "" }] });

  it("pairs an old upload's renamed parts by name ignoring case, then by instrument", () => {
    // carnaval-bh/2026 on staging: labels saved by the old exporter, not the file's part names.
    const parts = [
      part("bombardino", "bombardino"), part("pete pirata", "trompete"), part("tuba eb", "tuba eb"),
      part("tuba", "tuba"), part("sax alto", "sax alto"), part("bone pirata", "trombone"),
    ];
    const catalog = [
      catalogPart(1, "Euphonium", "euphonium"), catalogPart(2, "Trompete em B♭", "bb-trumpet"),
      catalogPart(3, "TUBA-EB", "eb-tuba"), catalogPart(4, "TUBA", "bb-tuba"),
      catalogPart(5, "Saxofone Contralto", "alto-saxophone"), catalogPart(6, "Trombone", "trombone"),
    ];
    const result = positionConversionParts(parts, catalog, DEFAULT_FORMATTING_PROFILE);
    expect(result.choices.map(({ name, ordinal, instrument, fingerings }) => [name, ordinal, instrument, !!fingerings])).toEqual([
      ["bombardino", 1, "bombardino", true],
      ["pete pirata", 2, "trompete pirata", true],
      ["tuba eb", 3, "tuba eb", true],
      ["tuba", 4, "tuba", true],
      ["sax alto", 5, "sax alto", false],
      ["bone pirata", 6, "trombone pirata", false],
    ]);
    expect([...result.legacyTrumpets]).toEqual([[2, parts[1]]]);
    expect(result.unmatched).toEqual([]);
  });

  it("keeps only the pirata when a score has a plain and a pirata trumpet or trombone", () => {
    const parts = [
      part("trompete", "trompete"), part("pete pirata", "trompete"),
      part("bone", "trombone"), part("bone pirata", "trombone"), part("flauta", "flauta"),
    ];
    const catalog = [catalogPart(1, "TROMPETE", "bb-trumpet"), catalogPart(2, "BONE", "trombone")];
    const result = positionConversionParts(parts, catalog, DEFAULT_FORMATTING_PROFILE);
    expect(result.dropped).toEqual([parts[2], parts[0]]);
    expect(result.choices).toEqual([
      { ordinal: 1, name: "pete pirata", instrument: "trompete pirata", fingerings: true },
      { ordinal: 2, name: "bone pirata", instrument: "trombone pirata" },
    ]);
    expect([...result.untouched.values()]).toEqual([parts[3]]);
    expect(result.unmatched).toEqual([parts[4]]);
  });

  it("drops a second name saved for an instrument whose part is already paired", () => {
    // Lepo Lepo: each instrument saved twice, one part each in the file.
    const parts = [part("flauta", "flauta"), part("flauta transversal", "flauta"), part("sax alto", "sax alto"), part("saxofone alto", "sax alto")];
    const catalog = [catalogPart(1, "Flauta Transversal", "flute"), catalogPart(2, "Saxofone Alto", "alto-saxophone")];
    const result = positionConversionParts(parts, catalog, DEFAULT_FORMATTING_PROFILE);
    expect(result.choices.map(({ name, ordinal }) => [name, ordinal])).toEqual([["flauta transversal", 1], ["saxofone alto", 2]]);
    expect(result.dropped).toEqual([parts[0], parts[2]]);
    expect(result.unmatched).toEqual([]);
  });

  it("reads old part names that give a key instead of an instrument", () => {
    // Alalaô and Não É Mole Não Guadalupe: the "Bb" staff is a trumpet carrying the tenor sax.
    const parts = [part("flauta", "flauta"), part("sax alto", "sax alto"), part("sax tenor", "sax tenor"), part("pete pirata", "trompete")];
    const catalog = [
      catalogPart(1, "C clavG", "flute"), catalogPart(2, "Eb", "alto-saxophone"),
      catalogPart(3, "Bb", "bb-trumpet"), catalogPart(4, "Bb - Pirata", "bb-trumpet"),
    ];
    const result = positionConversionParts(parts, catalog, DEFAULT_FORMATTING_PROFILE);
    expect(result.choices.map(({ name, ordinal }) => [name, ordinal])).toEqual([
      ["flauta", 1], ["sax alto", 2], ["sax tenor", 3], ["pete pirata", 4],
    ]);
    const alto = positionConversionParts([part("sax alto", "sax alto")], [catalogPart(1, "Alto", "")], DEFAULT_FORMATTING_PROFILE);
    expect(alto.choices).toEqual([{ ordinal: 1, name: "sax alto", instrument: "sax alto" }]);
  });

  it("gives the file's only trombone to the pirata even when the plain name matches it", () => {
    // Hotstepper: "trombone" and "bone pirata" saved, one TROMBONE part in the file.
    const parts = [part("bone pirata", "trombone"), part("trombone", "trombone")];
    const result = positionConversionParts(parts, [catalogPart(1, "TROMBONE", "trombone")], DEFAULT_FORMATTING_PROFILE);
    expect(result.choices).toEqual([{ ordinal: 1, name: "bone pirata", instrument: "trombone pirata" }]);
    expect(result.dropped).toEqual([parts[1]]);
  });

  it("converts a second trumpet that has its own part in the file", () => {
    const parts = [part("Trompete 1", "trompete pirata"), part("Trompete 2", "trompete")];
    const catalog = [catalogPart(1, "Trompete 1", "bb-trumpet"), catalogPart(2, "Trompete 2", "bb-trumpet")];
    const result = positionConversionParts(parts, catalog, DEFAULT_FORMATTING_PROFILE);
    expect(result.dropped).toEqual([]);
    expect([...result.untouched.values()]).toEqual([]);
    expect([...result.legacyTrumpets]).toEqual([[1, parts[0]], [2, parts[1]]]);
  });

  it("converts a trumpet saved as plain, as an old pirata, and leaves the trombone", () => {
    const parts = [part("pete", "trompete"), part("bone", "trombone"), part("sax tenor", "sax tenor")];
    const catalog = [catalogPart(1, "PETE", "brass.trumpet"), catalogPart(2, "BONE", "brass.trombone"), catalogPart(3, "SAX TENOR", "brass.trumpet")];
    const result = positionConversionParts(parts, catalog, DEFAULT_FORMATTING_PROFILE);
    expect(result.choices.map(({ ordinal, instrument, fingerings }) => [ordinal, instrument, fingerings === true]))
      .toEqual([[1, "trompete pirata", true], [2, "trombone", false], [3, "sax tenor", false]]);
    expect([...result.legacyTrumpets]).toEqual([[1, parts[0]]]);
  });

  it("does not pair by instrument when two parts could be the same instrument", () => {
    const parts = [part("pete pirata", "trompete")];
    const catalog = [catalogPart(1, "Trompete 1", "bb-trumpet"), catalogPart(2, "Trompete 2", "bb-trumpet")];
    expect(() => positionConversionParts(parts, catalog, DEFAULT_FORMATTING_PROFILE))
      .toThrow("Não foi possível identificar a parte “pete pirata” sem ambiguidade.");
  });

  describe("with a trumpet in each pirata", () => {
    const saved = (name: string, instrument: PartData["instrument"], fingeringNotation: PartData["fingeringNotation"]) =>
      ({ ...part(name, instrument), fingeringNotation });
    // "Allah-Lá-Ô": both sent through the website, only one of them set to valves.
    const valves = saved("Bb", "trompete pirata", "valves");
    const positions = saved("Bb - Pirata", "trompete pirata", "positions");
    const tuba = saved("Tuba", "tuba", "positions");
    const catalogOf = (parts: readonly PartData[]) => parts.map(({ name }, index) => ({ name, ordinal: index + 1 }));

    it("keeps the positions page, with the valves page of the same notes as its old pirata", () => {
      for (const parts of [[valves, positions, tuba], [positions, valves, tuba]]) {
        const ordinal = parts.indexOf(positions) + 1;
        const result = positionConversionParts(parts, catalogOf(parts), DEFAULT_FORMATTING_PROFILE, (a, b) => a !== b);
        expect([...result.legacyTrumpets]).toEqual([[ordinal, valves]]);
        expect(result.untouched.get(ordinal)).toBe(positions);
        expect(result.dropped).toEqual([valves]);
        expect(result.converted.size).toBe(0);
        expect(result.choices.map(({ name }) => name)).toEqual(["Bb - Pirata", "Tuba"]);
      }
    });

    it("converts the valves trumpet on its own when the notes differ", () => {
      const parts = [valves, positions];
      const result = positionConversionParts(parts, catalogOf(parts), DEFAULT_FORMATTING_PROFILE, () => false);
      expect([...result.legacyTrumpets]).toEqual([[1, valves]]);
      expect([...result.converted]).toEqual([[1, valves]]);
      expect([...result.untouched]).toEqual([[2, positions]]);
      expect(result.dropped).toEqual([]);
    });

    it("merges nothing when a third trumpet has the same notes", () => {
      const parts = [valves, positions, saved("Trompete 3", "trompete pirata", "valves")];
      const result = positionConversionParts(parts, catalogOf(parts), DEFAULT_FORMATTING_PROFILE, (a, b) => a !== b);
      expect(result.dropped).toEqual([]);
      expect([...result.converted.keys()]).toEqual([1, 3]);
    });
  });
});
