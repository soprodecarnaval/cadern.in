import { describe, expect, it } from "vitest";
import type { PartData, ScoreRevisionDoc } from "../../types/docs";
import type { WithId } from "./db";
import type { ParsedPart, ParsedScore } from "./parseUploadedFiles";
import { withBaseConversion } from "./reformatConversion";

const file = (url: string) => ({ path: url, url });
const legacyTrumpet = { svg: [file("old.svg")], midi: file("old.midi"), origin: { songbookId: "book", baseRevisionId: "b1" } };
const positionConversion = { songbookId: "book", baseRevisionId: "b1", sourceRevisionId: "v3" };
const saved = (name: string, instrument: PartData["instrument"], extra: Partial<PartData> = {}): PartData =>
  ({ name, instrument, svg: [file("page.svg")], midi: file("part.midi"), ...extra });
const base = (parts: PartData[], extra: Partial<ScoreRevisionDoc> = {}) =>
  ({ id: "v4", parts, positionConversion, ...extra }) as WithId<ScoreRevisionDoc>;
const drawn = (name: string, instrument: ParsedPart["instrument"]): ParsedPart => ({ name, instrument, basename: name, svg: ["new.svg"], midi: "new.midi" });
const rendered = (parts: ParsedPart[], notation?: "positions" | "valves" | "file") => ({
  parsed: { parts } as ParsedScore,
  report: {
    profile: { profileVersion: 1 as const, ...(notation ? { fingering: { notation } } : {}) },
    parts: parts.map(({ name, instrument }, index) => ({ name, instrument, ordinal: index + 1 })),
  },
});

describe("withBaseConversion", () => {
  it("keeps the old trumpet page and the conversion marker on a reformat", () => {
    const result = withBaseConversion(
      rendered([drawn("Trompete", "trompete pirata"), drawn("Flauta", "flauta")]),
      base([saved("Trompete", "trompete pirata", { legacyTrumpet }), saved("Flauta", "flauta")]),
    );
    expect(result).toMatchObject({ reformatOf: "v4", positionConversion });
    expect(result.parts.map((part) => part.legacyTrumpet)).toEqual([legacyTrumpet, undefined]);
    expect(result.parts[0].svg).toEqual(["new.svg"]);
  });

  it("keeps the marker of a conversion without a trumpet, and adds none to an unconverted version", () => {
    const tuba = rendered([drawn("Tuba", "tuba")]);
    expect(withBaseConversion(tuba, base([saved("Tuba", "tuba")])).positionConversion).toEqual(positionConversion);
    const plain = withBaseConversion(tuba, base([saved("Tuba", "tuba")], { positionConversion: undefined }));
    expect(plain.reformatOf).toBe("v4");
    expect(plain).not.toHaveProperty("positionConversion");
  });

  it.each(["valves", "file"] as const)("carries nothing when the reformat goes back to %s fingerings", (notation) => {
    const result = withBaseConversion(
      rendered([drawn("Trompete", "trompete pirata")], notation), base([saved("Trompete", "trompete pirata", { legacyTrumpet })]));
    expect(result).not.toHaveProperty("positionConversion");
    expect(result.parts[0].legacyTrumpet).toBeUndefined();
  });

  it("does not give the old page to another instrument or to an ambiguous name", () => {
    const converted = saved("Bb", "trompete pirata", { legacyTrumpet });
    expect(withBaseConversion(rendered([drawn("Bb", "clarinete")]), base([converted])).parts[0].legacyTrumpet).toBeUndefined();
    const twice = withBaseConversion(rendered([drawn("Bb", "trompete pirata")]), base([converted, converted]));
    expect(twice.parts[0].legacyTrumpet).toBeUndefined();
  });
});
