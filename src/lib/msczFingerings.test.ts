import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { fileNotation, notationOf, PIRATA_TAG, readMsczFingerings } from "./msczFingerings";

const staff = (texts: string[], tag = "Fingering") =>
  `<Staff id="1"><Measure><voice><Chord>${texts.map((text) => `<${tag}><text>${text}</text></${tag}>`).join("")}</Chord></voice></Measure></Staff>`;
const part = (name: string, id = "bb-trumpet") =>
  `<Part><Staff id="1"/><trackName>${name}</trackName><Instrument id="${id}"><longName>${name}</longName></Instrument></Part>`;
const score = (body: string) => `<?xml version="1.0"?><museScore version="4.20"><Score>${body}</Score></museScore>`;
const mscz = (files: Record<string, string>) =>
  zipSync(Object.fromEntries(Object.entries(files).map(([name, xml]) => [name, strToU8(xml)])));

describe("notationOf", () => {
  it.each([
    [["0", "1", "2", "12"], "valves"],
    [["1", "2\n3", "1"], "valves"],
    [["1", "3", "4", "7"], "positions"],
    [["7", "9", "12"], "positions"],
    [[], "none"],
    [["1", "2", "3"], undefined],
    [["0", "7"], undefined],
    [["f"], undefined],
  ])("reads %j as %s", (texts, notation) => {
    expect(notationOf(texts)).toBe(notation);
  });

  it("uses the plugin's stamp only when the numbers fit both", () => {
    expect(notationOf(["1", "2"], "positions")).toBe("positions");
    expect(notationOf(["0", "12"], "positions")).toBe("valves");
    expect(notationOf(["0", "7"], "positions")).toBeUndefined();
    expect(notationOf([], "positions")).toBe("none");
  });
});

describe("readMsczFingerings", () => {
  it("reads each part's own staff, and old piratas written as staff text", () => {
    const file = mscz({ "score.mscx": score(
      part("Trompete") + part("Flauta", "flute") + part("Tuba", "bb-tuba") +
      staff(["4", "5"]) + staff([]) + staff(["0", "2x"], "StaffText")) });
    expect(readMsczFingerings(file)).toEqual([
      { name: "Trompete", family: "trumpet", notation: "positions" },
      { name: "Flauta", family: null, notation: "none" },
      { name: "Tuba", family: "tuba", notation: "valves" },
    ]);
  });

  it.each([
    ["nested in the score", (saved: string) => ({ "score.mscx": score(part("Trompete em B♭") + staff([]) + `<Score>${saved}</Score>`) })],
    ["under Excerpts/", (saved: string) => ({ "Excerpts/0.mscx": score(saved), "score.mscx": score(part("Trompete em B♭") + staff([])) })],
  ])("reads part scores saved %s under their own name", (_, files) => {
    const saved = `${part("Trompete em B♭")}${staff(["0"])}<name>a_banda_PETE_COM_PIRATA</name>`;
    expect(readMsczFingerings(mscz(files(saved)))).toEqual([
      { name: "Trompete em B♭", family: "trumpet", notation: "none" },
      { name: "a_banda_PETE_COM_PIRATA", family: "trumpet", notation: "valves" },
    ]);
  });
});

describe("the plugin's stamp", () => {
  it("settles a valved part, but never makes a trombone a valve part", () => {
    const file = mscz({ "score.mscx": score(
      `<metaTag name="${PIRATA_TAG}">valves</metaTag>` + part("Trompete") + part("Trombone", "trombone") +
      staff(["1", "2"]) + staff(["1", "2"])) });
    expect(readMsczFingerings(file).map(({ notation }) => notation)).toEqual(["valves", "positions"]);
  });
});

describe("fileNotation", () => {
  const trumpet = (name: string, notation?: "valves" | "positions" | "none") => ({ name, family: "trumpet" as const, notation });

  it("tells the trumpet with pirata from the one without by the saved name", () => {
    const file = [trumpet("Trompete em B♭", "none"), trumpet("Trompete em B♭", "valves")];
    expect(fileNotation({ name: "pete com pirata", instrument: "trompete" }, file)).toBe("valves");
    expect(fileNotation({ name: "pete sem pirata", instrument: "trompete" }, file)).toBe("none");
    expect(fileNotation({ name: "pete", instrument: "trompete" }, file)).toBeUndefined();
  });

  it("prefers the part of the same name, after the song's", () => {
    const file = [trumpet("Trompete", "none"), trumpet("a_banda_PETE_1", "positions"), trumpet("a_banda_PETE_2", "valves")];
    expect(fileNotation({ name: "pete 1", instrument: "trompete" }, file)).toBe("positions");
  });

  it("says nothing without a part of the instrument, or for one without piratas", () => {
    expect(fileNotation({ name: "Tuba", instrument: "tuba" }, [trumpet("Trompete", "valves")])).toBeUndefined();
    expect(fileNotation({ name: "Flauta", instrument: "flauta" }, [trumpet("Trompete", "valves")])).toBeUndefined();
  });
});
