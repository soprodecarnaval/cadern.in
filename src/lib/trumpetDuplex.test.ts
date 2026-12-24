import { describe, expect, it } from "vitest";
import type { PartViewModel } from "../../types/viewModels";
import type { Section } from "./pdfGeneration";
import { hasLegacyTrumpet, legacyTrumpetPart, needsTrumpetDuplexBlank, trumpetBack, unverifiedTrumpetParts } from "./trumpetDuplex";

const origin = { songbookId: "book", baseRevisionId: "v1" };
const part: PartViewModel = {
  name: "Trompete 1", instrument: "trompete pirata", svg: ["front"], midi: "midi",
  legacyTrumpet: { origin, svg: ["back"], midi: "old-midi" },
};

describe("trumpet duplex", () => {
  it("pairs the stored back with the same whole part and refuses counts alone", () => {
    expect(trumpetBack(part)).toBe("back");
    expect(trumpetBack({ ...part, legacyTrumpet: undefined })).toBeUndefined();
    expect(trumpetBack({ ...part, svg: ["front", "another"], legacyTrumpet: { origin, svg: ["back", "another"], midi: "" } }))
      .toBeUndefined();
  });

  it("finds the first trumpet with old pages, ignoring other parts", () => {
    const without = { ...part, name: "Trompete 2", legacyTrumpet: undefined };
    const empty = { ...part, legacyTrumpet: { origin, svg: [], midi: "" } };
    expect(legacyTrumpetPart([without, empty, part])).toBe(part);
    expect(legacyTrumpetPart([without, empty])).toBeUndefined();
  });

  it("has an old pirata when a song still in the songbook has one", () => {
    const book = (deleted: boolean) => [{ title: "", scores: [{ deleted, revision: { parts: [part] } }] }] as unknown as Section[];
    expect(hasLegacyTrumpet(book(false))).toBe(true);
    expect(hasLegacyTrumpet(book(true))).toBe(false);
  });

  it("reports each unverified trumpet part, ignoring other instruments and removed songs", () => {
    const sections = [{ title: "", scores: [
      { score: { title: "Marcha" }, revision: { parts: [
        part, { ...part, name: "Trompete 2", legacyTrumpet: undefined },
        { ...part, instrument: "tuba", legacyTrumpet: undefined },
      ] } },
      { deleted: true, score: { title: "Antiga" }, revision: { parts: [{ ...part, legacyTrumpet: undefined }] } },
    ] }] as unknown as Section[];
    expect(unverifiedTrumpetParts(sections)).toEqual(["Marcha — Trompete 2"]);
  });

  it.each([1, 2, 3, 4, 5, 6, 11, 12])("starts on recto after front matter ending at PDF index %i", (last) => {
    const first = last + (needsTrumpetDuplexBlank(last) ? 2 : 1);
    expect(first % 2).toBe(0);
    expect((first + 1) % 2).toBe(1);
  });
});
