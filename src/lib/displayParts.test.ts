import { describe, expect, it } from "vitest";
import type { PartData } from "../../types/docs";
import { toDisplayParts } from "./displayParts";

const file = (url: string) => ({ path: url, url });
const part = (name: string, instrument: PartData["instrument"], old?: string[]): PartData => ({
  name, instrument, svg: [file(`${name}.svg`)], midi: file(`${name}.midi`),
  ...(old ? { legacyTrumpet: {
    svg: old.map(file), midi: file(`${name}-old.midi`), origin: { songbookId: "another-book", baseRevisionId: "v1" },
  } } : {}),
});

describe("toDisplayParts", () => {
  it("shows the old pirata after its converted trumpet, whichever songbook converted it", () => {
    const shown = toDisplayParts([part("Trumpet in B♭", "trompete pirata", ["old.svg"]), part("Flute", "flauta")]);
    expect(shown.map(({ name, label }) => [name, label])).toEqual([
      ["Trumpet in B♭", undefined],
      ["Trumpet in B♭ (pirata antigo)", "Trompete (pirata antigo)"],
      ["Flute", undefined],
    ]);
    expect(shown[1]).toMatchObject({ svgUrls: ["old.svg"], midiUrl: "Trumpet in B♭-old.midi" });
  });

  it("numbers each old pirata as its own trumpet", () => {
    const shown = toDisplayParts([part("Tpt 1", "trompete pirata", ["a.svg"]), part("Tpt 2", "trompete pirata", ["b.svg"])]);
    expect(shown.flatMap(({ label }) => label ?? [])).toEqual(["Trompete 1 (pirata antigo)", "Trompete 2 (pirata antigo)"]);
  });

  it("adds nothing without old pages", () => {
    expect(toDisplayParts([part("Tpt", "trompete pirata"), part("Tpt 2", "trompete pirata", [])])).toHaveLength(2);
  });
});
