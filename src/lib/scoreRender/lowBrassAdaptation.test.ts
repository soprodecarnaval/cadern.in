// Fixture: the first 12 measures of each tuba part of test-scores/all-instruments.mscz (see
// tubaNotation.test.ts); the other scores are written here, note by note.
import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import { describe, expect, it } from "vitest";
import tubas from "./fixtures/allInstrumentsTubas.json";
import { writtenMidi } from "./fingering";
import { adaptLowBrass, soundingRange, withAdaptedParts, type LowBrassTarget } from "./lowBrassAdaptation";
import type { XmlCodec } from "./partTransform";

const codec: XmlCodec = {
  parse: (text) => new DOMParser().parseFromString(text, "application/xml") as unknown as Document,
  serialize: (document) => new XMLSerializer().serializeToString(document as never),
};

type Note = {
  midi?: number;
  chord?: boolean;
  tie?: ("start" | "stop")[];
  grace?: boolean;
  cue?: boolean;
  unpitched?: boolean;
};
const SPELLING: [string, number][] = [["C", 0], ["C", 1], ["D", 0], ["D", 1], ["E", 0], ["F", 0], ["F", 1], ["G", 0], ["G", 1], ["A", 0], ["A", 1], ["B", 0]];
function noteXml({ midi, chord, tie = [], grace, cue, unpitched }: Note): string {
  const [step, alter] = SPELLING[(midi ?? 0) % 12];
  const octave = Math.floor((midi ?? 0) / 12) - 1;
  const pitch = unpitched
    ? "<unpitched><display-step>E</display-step><display-octave>4</display-octave></unpitched>"
    : midi === undefined
      ? "<rest/>"
      : `<pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ""}<octave>${octave}</octave></pitch>`;
  return `<note>${grace ? "<grace/>" : ""}${cue ? "<cue/>" : ""}${chord ? "<chord/>" : ""}${pitch}${grace ? "" : "<duration>1</duration>"}` +
    `${tie.map((type) => `<tie type="${type}"/>`).join("")}<voice>1</voice><type>quarter</type>` +
    `${tie.length ? `<notations>${tie.map((type) => `<tied type="${type}"/>`).join("")}</notations>` : ""}</note>`;
}
/** A two-part score: P1 the tuba (concert pitch, bass clef unless `treble`), P2 a trumpet. */
function score(measures: Note[][], options: { clef?: string; transpose?: string } = {}): string {
  const body = (id: string, notes: Note[][], attributes: string) =>
    `<part id="${id}">${notes.map((measure, i) => `<measure number="${i + 1}">${i === 0 ? attributes : ""}${measure.map(noteXml).join("")}</measure>`).join("")}</part>`;
  const clef = options.clef ?? "<clef><sign>F</sign><line>4</line></clef>";
  return `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list>` +
    `<score-part id="P1"><part-name>Tuba</part-name><score-instrument id="P1-I1"><instrument-name>Tuba</instrument-name></score-instrument><midi-instrument id="P1-I1"><midi-program>59</midi-program></midi-instrument></score-part>` +
    `<score-part id="P2"><part-name>Trompete</part-name></score-part></part-list>` +
    body("P1", measures, `<attributes><divisions>1</divisions>${clef}${options.transpose ?? ""}</attributes>`) +
    body("P2", [[{ midi: 30 }, { midi: 90 }]], "<attributes><divisions>1</divisions><clef><sign>G</sign><line>2</line></clef></attributes>") +
    `</score-partwise>`;
}

const root = (xml: string) => codec.parse(xml).documentElement;
const part = (xml: string, id: string) => Array.from(root(xml).getElementsByTagName("part")).find((p) => p.getAttribute("id") === id)!;
const notes = (element: Element) => Array.from(element.getElementsByTagName("note"));
/** Written MIDI pitches, by measure; null for rests and unpitched notes. */
const pitches = (element: Element) => Array.from(element.getElementsByTagName("measure"), (m) => notes(m).map(writtenMidi));
const spelling = (element: Element) =>
  Array.from(element.getElementsByTagName("pitch")).map((pitch) =>
    ["step", "alter", "octave"].map((name) => pitch.getElementsByTagName(name)[0]?.textContent ?? "").join(""),
  );
const clefs = (element: Element) =>
  Array.from(element.getElementsByTagName("clef")).map((clef) =>
    ["sign", "line", "clef-octave-change"].map((name) => clef.getElementsByTagName(name)[0]?.textContent ?? "").join(""),
  );
const ties = (note: Element) => Array.from(note.getElementsByTagName("tie"), (tie) => tie.getAttribute("type"));
const tied = (note: Element) => Array.from(note.getElementsByTagName("tied"), (tie) => tie.getAttribute("type"));
const hasChord = (note: Element) => note.getElementsByTagName("chord").length > 0;
const ID: Record<LowBrassTarget, string> = { bombardino: "P-adapt-bombardino", "tuba eb": "P-adapt-tuba-eb" };

describe("soundingRange", () => {
  it("is what the 3-valve tables reach", () => {
    expect(soundingRange("bombardino")).toEqual({ low: 40, high: 72 });
    expect(soundingRange("tuba eb")).toEqual({ low: 33, high: 65 });
  });
});

describe("adaptLowBrass", () => {
  it.each(["bombardino", "tuba eb"] as const)("moves %s's out-of-range notes by the fewest octaves", (target) => {
    const { low, high } = soundingRange(target);
    const xml = score([[{ midi: low - 1 }, { midi: low }, { midi: high }, { midi: high + 1 }], [{ midi: low - 13 }, { midi: high + 13 }, { midi: low - 24 }]]);
    const result = adaptLowBrass(xml, "P1", target, codec);
    expect(result.partId).toBe(ID[target]);
    expect(pitches(part(result.musicXml, result.partId))).toEqual([
      [low + 11, low, high, high - 11],
      [low + 11, high - 11, low],
    ]);
    expect(result.report).toEqual({ moved: 5, total: 7, merged: 0, lowest: low, highest: high });
  });

  it("only changes <octave>, keeping steps and accidentals", () => {
    const xml = score([[{ midi: 37 }]]); // C♯2
    const result = adaptLowBrass(xml, "P1", "bombardino", codec);
    expect(spelling(part(result.musicXml, result.partId))).toEqual(["C13"]);
  });

  it("moves a tie chain across a barline together", () => {
    const xml = score([
      [{ midi: 39, tie: ["start"] }],
      [{ midi: 39, tie: ["stop", "start"] }],
      [{ midi: 39, tie: ["stop"] }, { midi: 45 }],
    ]);
    const result = adaptLowBrass(xml, "P1", "bombardino", codec);
    const adapted = part(result.musicXml, result.partId);
    expect(pitches(adapted)).toEqual([[51], [51], [51, 45]]);
    expect(notes(adapted).slice(0, 3).map(ties)).toEqual([["start"], ["stop", "start"], ["stop"]]);
    expect(result.report.moved).toBe(3);
  });

  it("includes grace and cue notes, skips rests and unpitched notes", () => {
    const xml = score([[{ midi: 30, grace: true }, { midi: 80, cue: true }, {}, { midi: 20, unpitched: true }]]);
    const result = adaptLowBrass(xml, "P1", "bombardino", codec);
    expect(pitches(part(result.musicXml, result.partId))).toEqual([[42, 68, null, null]]);
    expect(result.report).toMatchObject({ moved: 2, total: 2 });
  });

  it("merges a chord note that lands on another's pitch", () => {
    const xml = score([[{ midi: 39 }, { midi: 51, chord: true }, { midi: 55, chord: true }]]);
    const result = adaptLowBrass(xml, "P1", "bombardino", codec);
    const adapted = part(result.musicXml, result.partId);
    expect(pitches(adapted)).toEqual([[51, 55]]);
    expect(notes(adapted).map(hasChord)).toEqual([false, true]);
    expect(result.report).toMatchObject({ moved: 1, total: 3, merged: 1 });
  });

  it("keeps the tied note of a unison, promoting it when the chord's first note goes", () => {
    const xml = score([
      [{ midi: 51 }, { midi: 39, chord: true, tie: ["start"] }],
      [{ midi: 39, tie: ["stop"] }],
    ]);
    const result = adaptLowBrass(xml, "P1", "bombardino", codec);
    const adapted = part(result.musicXml, result.partId);
    expect(pitches(adapted)).toEqual([[51], [51]]);
    const [first, second] = notes(adapted);
    expect(hasChord(first)).toBe(false);
    expect(first.getElementsByTagName("duration")[0]?.textContent).toBe("1");
    expect(ties(first)).toEqual(["start"]);
    expect(ties(second)).toEqual(["stop"]);
    expect(result.report).toMatchObject({ moved: 2, total: 3, merged: 1 });
  });

  it("moves the kept note's missing ties over from the dropped one", () => {
    const xml = score([
      [{ midi: 51, tie: ["stop"] }, { midi: 39, chord: true, tie: ["start"] }],
      [{ midi: 39, tie: ["stop"] }],
    ]);
    const result = adaptLowBrass(xml, "P1", "bombardino", codec);
    const [first] = notes(part(result.musicXml, result.partId));
    expect(ties(first)).toEqual(["stop", "start"]);
    expect(tied(first)).toEqual(["stop", "start"]);
  });

  it("writes the copy at concert pitch in bass clef, renamed, without <transpose>", () => {
    // A treble-clef B♭ tuba: written a major ninth plus an octave above sounding.
    const xml = score([[{ midi: 62 }, { midi: 100 }]], {
      clef: "<clef><sign>G</sign><line>2</line></clef>",
      transpose: "<transpose><diatonic>-1</diatonic><chromatic>-2</chromatic><octave-change>-2</octave-change></transpose>",
    });
    for (const target of ["bombardino", "tuba eb"] as const) {
      const result = adaptLowBrass(xml, "P1", target, codec);
      const adapted = part(result.musicXml, result.partId);
      expect(adapted.getElementsByTagName("transpose")).toHaveLength(0);
      expect(clefs(adapted)).toEqual(["F4"]);
      expect(pitches(adapted)).toEqual([[soundingRange(target).low + (target === "bombardino" ? 8 : 3), 62]]);
      const scorePart = Array.from(root(result.musicXml).getElementsByTagName("score-part")).find((p) => p.getAttribute("id") === result.partId)!;
      expect(scorePart.getElementsByTagName("part-name")[0].textContent).toBe(target === "bombardino" ? "Bombardino" : "Tuba em E♭");
      expect(scorePart.getElementsByTagName("score-instrument")[0].getAttribute("id")).toBe(`${result.partId}-I1`);
    }
  });

  it("throws when the source part is missing", () => {
    expect(() => adaptLowBrass(score([[{ midi: 40 }]]), "P9", "bombardino", codec)).toThrow(/P9/);
  });
});

describe("adaptLowBrass on all-instruments.mscz", () => {
  /** One score of the fixture's parts, in the order given. */
  const combined = (...ids: (keyof typeof tubas)[]) => {
    const [first, ...rest] = ids.map((id) => codec.parse(tubas[id].musicXml));
    const list = first.getElementsByTagName("part-list")[0];
    for (const document of rest) {
      list.appendChild(first.importNode(document.getElementsByTagName("score-part")[0], true));
      first.documentElement.appendChild(first.importNode(document.getElementsByTagName("part")[0], true));
    }
    return codec.serialize(first);
  };

  it.each(["bombardino", "tuba eb"] as const)("gives a treble B♭ tuba (−26) the same %s part as the concert one", (target) => {
    const concert = adaptLowBrass(tubas["bb-tuba"].musicXml, "P15", target, codec);
    const treble = adaptLowBrass(tubas["bb-tuba-treble"].musicXml, "P16", target, codec);
    const fromConcert = part(concert.musicXml, concert.partId);
    const fromTreble = part(treble.musicXml, treble.partId);
    expect(pitches(fromTreble)).toEqual(pitches(fromConcert));
    expect(treble.report).toEqual(concert.report);
    expect(clefs(fromTreble).every((clef) => clef === "F4")).toBe(true);
    expect(fromTreble.getElementsByTagName("transpose")).toHaveLength(0);

    // Every note is in range, and each moved by the fewest octaves from its sounding pitch.
    const { low, high } = soundingRange(target);
    const source = pitches(part(tubas["bb-tuba"].musicXml, "P15")).flat();
    const adapted = pitches(fromConcert).flat();
    let moved = 0;
    adapted.forEach((midi, i) => {
      const before = source[i];
      if (midi === null || before === null) {return;}
      expect(midi).toBeGreaterThanOrEqual(low);
      expect(midi).toBeLessThanOrEqual(high);
      expect(Math.abs(midi - before) % 12).toBe(0);
      expect(midi - before > 0 ? midi - 12 < low : midi - before < 0 ? midi + 12 > high : true).toBe(true);
      if (midi !== before) {moved++;}
    });
    expect(concert.report.moved).toBe(moved);
    expect(moved).toBeGreaterThan(0);
    expect(concert.report.total).toBe(source.filter((midi) => midi !== null).length);
    expect(concert.report.lowest).toBe(Math.min(...adapted.filter((m): m is number => m !== null)));
    expect(concert.report.highest).toBe(Math.max(...adapted.filter((m): m is number => m !== null)));
  });

  it("adds the parts after the source and leaves every other part byte-identical", () => {
    const xml = combined("bb-tuba", "bass-eb-tuba", "bb-tuba-treble");
    const once = adaptLowBrass(xml, "P15", "bombardino", codec);
    const twice = adaptLowBrass(once.musicXml, "P15", "tuba eb", codec);
    const document = codec.parse(twice.musicXml);
    const order = (name: string) => Array.from(document.getElementsByTagName(name), (element) => element.getAttribute("id"));
    const expected = ["P15", "P-adapt-bombardino", "P-adapt-tuba-eb", "P13", "P16"];
    expect(order("score-part")).toEqual(expected);
    expect(order("part")).toEqual(expected);

    for (const element of [...Array.from(document.getElementsByTagName("score-part")), ...Array.from(document.getElementsByTagName("part"))]) {
      if (element.getAttribute("id")?.startsWith("P-adapt-")) {element.parentNode!.removeChild(element);}
    }
    expect(codec.serialize(document)).toBe(codec.serialize(codec.parse(xml)));
  });

  it("refuses to add a part twice", () => {
    const once = adaptLowBrass(tubas["bb-tuba"].musicXml, "P15", "bombardino", codec);
    expect(() => adaptLowBrass(once.musicXml, "P15", "bombardino", codec)).toThrow(/P-adapt-bombardino/);
  });
});

describe("withAdaptedParts", () => {
  const source = score([[{ midi: 30 }, { midi: 50 }]]);
  const both = adaptLowBrass(adaptLowBrass(source, "P1", "bombardino", codec).musicXml, "P1", "tuba eb", codec).musicXml;
  const ids = (xml: string, name: string) => Array.from(root(xml).getElementsByTagName(name)).map((element) => element.getAttribute("id"));

  it("copies the adapted parts after their source, leaving the rest as it was", () => {
    // The stored score as the exporter wrote it again: same parts, different text.
    const stored = source.replace("<part-name>Trompete</part-name>", "<part-name>Trompete B♭</part-name>");
    const merged = withAdaptedParts(stored, both, codec);
    expect(ids(merged, "score-part")).toEqual(ids(both, "score-part"));
    expect(ids(merged, "part")).toEqual(["P1", "P-adapt-bombardino", "P-adapt-tuba-eb", "P2"]);
    expect(merged).toContain("Trompete B♭");
    expect(codec.serialize(part(merged, "P-adapt-tuba-eb") as never as Document)).toBe(codec.serialize(part(both, "P-adapt-tuba-eb") as never as Document));
  });

  it("is the same text without adapted parts, and replaces parts copied before", () => {
    expect(withAdaptedParts(source, source, codec)).toBe(source);
    const once = withAdaptedParts(source, both, codec);
    expect(ids(withAdaptedParts(once, both, codec), "part")).toEqual(["P1", "P-adapt-bombardino", "P-adapt-tuba-eb", "P2"]);
  });

  it("copies only the parts asked for", () => {
    expect(ids(withAdaptedParts(source, both, codec, ["P-adapt-tuba-eb"]), "part")).toEqual(["P1", "P-adapt-tuba-eb", "P2"]);
    expect(withAdaptedParts(source, both, codec, [])).toBe(source);
  });

  it("puts a part whose source is missing last", () => {
    const other = source.replace(/id="P1"/g, 'id="P9"').replace(/id="P1-I1"/g, 'id="P9-I1"');
    expect(ids(withAdaptedParts(other, both, codec), "part")).toEqual(["P9", "P2", "P-adapt-bombardino", "P-adapt-tuba-eb"]);
  });
});
