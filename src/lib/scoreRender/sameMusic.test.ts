import { DOMParser } from "@xmldom/xmldom";
import { describe, expect, it } from "vitest";
import { samePartMusic } from "./sameMusic";

const parse = (xml: string) => new DOMParser().parseFromString(xml, "application/xml") as unknown as Document;
const note = (step: string, duration: number, extra = "") =>
  `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>${duration}</duration>${extra}</note>`;
const attributes = (divisions: number, chromatic = -2) =>
  `<attributes><divisions>${divisions}</divisions><transpose><chromatic>${chromatic}</chromatic></transpose></attributes>`;
const same = (a: string, b: string, mapped = ["a", "b"]) => samePartMusic({
  musicXml: `<score-partwise><part id="P1"><measure>${a}</measure></part><part id="P2"><measure>${b}</measure></part></score-partwise>`,
  parts: mapped.map((id, index) => ({
    id: `P${index + 1}`, name: id, instrumentNames: [], transposeChromatic: null, catalogPart: { id, name: id, origin: "generated" as const },
  })),
}, parse)("a", "b");

const tune = attributes(1) + note("C", 1) + note("D", 1);

describe("samePartMusic", () => {
  it("ignores fingerings, voices and how durations are counted", () => {
    const fingered = "<voice>2</voice><notations><technical><fingering>13</fingering></technical></notations>";
    expect(same(tune, attributes(4) + note("C", 4, fingered) + note("D", 4, fingered))).toBe(true);
  });

  it("tells apart another pitch, rhythm, onset, transposition or missing note", () => {
    const rest = "<note><rest/><duration>1</duration></note>";
    for (const other of [
      attributes(1) + note("C", 1) + note("E", 1),
      attributes(2) + note("C", 3) + note("D", 1),
      attributes(1) + note("C", 1) + rest + note("D", 1),
      attributes(1, 0) + note("C", 1) + note("D", 1),
      attributes(1) + note("C", 1),
    ]) {expect(same(tune, other)).toBe(false);}
  });

  it("never matches parts without notes or without one part of their own in the score", () => {
    expect(same(attributes(1), attributes(1))).toBe(false);
    expect(same(tune, tune, ["a"])).toBe(false);
    expect(same(tune, tune, ["a", "a"])).toBe(false);
  });
});
