import { describe, expect, it } from "vitest";
import { partRows, withFingerings } from "./enviarState";
import { effectiveLowBrass, lowBrassOffer, withAdaptedRows } from "./lowBrassState";

const part = (ordinal: number, name: string, ...ids: string[]) =>
  ({ ordinal, name, instruments: ids.map((id) => ({ id, soundId: null, longName: name, shortName: "" })) });

describe("lowBrassOffer", () => {
  it("offers both targets for a score with a B♭ tuba only", () => {
    const parts = [part(1, "Trompete", "bb-trumpet"), part(2, "Tuba", "bb-tuba")];
    expect(lowBrassOffer(partRows(parts), parts)).toEqual({ sources: [{ ordinal: 2, name: "Tuba" }], targets: ["bombardino", "tuba eb"] });
  });

  it("leaves out targets the score already has", () => {
    const parts = [part(1, "Tuba", "bb-sousaphone"), part(2, "Bombardino", "euphonium")];
    expect(lowBrassOffer(partRows(parts), parts).targets).toEqual(["tuba eb"]);
  });

  it("offers nothing without a B♭ tuba, or when the tuba changes instrument", () => {
    const eb = [part(1, "Tuba Eb", "eb-tuba")];
    expect(lowBrassOffer(partRows(eb), eb)).toEqual({ sources: [], targets: [] });
    const changing = [part(1, "Tuba", "bb-tuba", "euphonium")];
    expect(lowBrassOffer(partRows(changing), changing)).toEqual({ sources: [], targets: [] });
  });

  it("lists every tuba part as a source, and ignores adapted rows", () => {
    const parts = [part(1, "Tuba 1", "bb-tuba"), part(2, "Tuba 2", "bb-tuba-treble")];
    const rows = withAdaptedRows(partRows(parts), [{ ordinal: 3, target: "bombardino", moved: 4 }]);
    expect(lowBrassOffer(rows, parts)).toEqual({ sources: [{ ordinal: 1, name: "Tuba 1" }, { ordinal: 2, name: "Tuba 2" }], targets: ["bombardino", "tuba eb"] });
  });
});

describe("effectiveLowBrass", () => {
  const offer = { sources: [{ ordinal: 4, name: "Tuba" }], targets: ["tuba eb" as const] };
  it("defaults to the first source and keeps only offered targets", () => {
    expect(effectiveLowBrass({ source: null, targets: ["bombardino", "tuba eb"] }, offer)).toEqual({ source: 4, targets: ["tuba eb"] });
    expect(effectiveLowBrass({ source: 9, targets: ["bombardino"] }, offer)).toEqual({ source: 4, targets: [] });
  });
});

describe("withAdaptedRows", () => {
  const rows = partRows([part(1, "Tuba", "bb-tuba")]);
  it("appends one included, fingered row per adapted part", () => {
    const adapted = withAdaptedRows(rows, [{ ordinal: 2, target: "bombardino", moved: 3 }, { ordinal: 3, target: "tuba eb", moved: 0 }]);
    expect(adapted.map((row) => [row.ordinal, row.name, row.instrument, row.include, row.fingerings, row.adaptation])).toEqual([
      [1, "Tuba", "tuba", true, true, undefined],
      [2, "Bombardino", "bombardino", true, true, { target: "bombardino", moved: 3 }],
      [3, "Tuba E♭", "tuba eb", true, true, { target: "tuba eb", moved: 0 }],
    ]);
  });

  it("replaces previous adapted rows, keeping the user's name and fingerings", () => {
    const first = withAdaptedRows(rows, [{ ordinal: 2, target: "bombardino", moved: 3 }]);
    const edited = [first[0], { ...withFingerings(first[1], false), name: "Bombardino 1" }];
    expect(withAdaptedRows(edited, [{ ordinal: 2, target: "bombardino", moved: 5 }])[1])
      .toMatchObject({ name: "Bombardino 1", fingerings: false, adaptation: { moved: 5 } });
    expect(withAdaptedRows(edited, [])).toHaveLength(1);
  });
});
