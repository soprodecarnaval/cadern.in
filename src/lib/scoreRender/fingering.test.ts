import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import { describe, expect, it } from "vitest";
import { DEFAULT_FORMATTING_PROFILE, zFormattingProfile } from "../../../types/formattingProfile";
import { fingerPart, writtenMidi } from "./fingering";
import { transformPartMusicXml, type XmlCodec } from "./partTransform";

const codec: XmlCodec = {
  parse: (text) => new DOMParser().parseFromString(text, "application/xml") as unknown as Document,
  serialize: (document) =>
    new XMLSerializer().serializeToString(document as unknown as Parameters<XMLSerializer["serializeToString"]>[0]),
};

const note = (step: string, octave: number, extra = "", before = "") =>
  `<note>${before}<pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>1</duration>${extra}<type>quarter</type><stem>up</stem></note>`;

// A Bb trumpet part: written pitch, transposed down a major second.
const PART = `<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Trompete</part-name></score-part></part-list>
<part id="P1">
  <measure number="1">
    <attributes><divisions>1</divisions><transpose><diatonic>-1</diatonic><chromatic>-2</chromatic></transpose></attributes>
    ${note("C", 4)}
    ${note("E", 4)}${note("C", 4, "", "<chord/>")}
    ${note("D", 4, '<tie type="start"/>')}
    ${note("D", 4, '<tie type="stop"/>')}
  </measure>
  <measure number="2">
    ${note("G", 4, "", "<grace/>")}
    <note><rest/><duration>1</duration><type>quarter</type></note>
    ${note("C", 7)}
    <note><pitch><step>F</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type><stem>up</stem><notations><articulations><staccato/></articulations></notations><lyric><text>la</text></lyric></note>
  </measure>
</part></score-partwise>`;

const fingeringsOf = (document: Document) =>
  Array.from(document.getElementsByTagName("note"), (n) => n.getElementsByTagName("fingering")[0]?.textContent ?? null);

describe("fingerPart", () => {
  it("reads written pitch", () => {
    const document = codec.parse(PART);
    expect(writtenMidi(document.getElementsByTagName("note")[0])).toBe(60);
  });

  it("fingers the lowest note of each chord by sounding pitch, skipping ties, grace notes and rests", () => {
    const document = codec.parse(PART);
    const asked: number[] = [];
    const report = fingerPart(document.getElementsByTagName("part")[0], (sounding) => {
      asked.push(sounding);
      return sounding > 90 ? "" : `p${sounding}`;
    });
    // Written C4 sounds Bb3 (58) on a Bb trumpet.
    expect(asked).toEqual([58, 58, 60, 94, 63]);
    expect(fingeringsOf(document)).toEqual(["p58", null, "p58", "p60", null, null, null, null, "p63"]);
    expect(report).toEqual({ partId: "P1", fingered: 4, unfingered: 1 });
  });

  it("points every stem of the part down, grace notes aside, and keeps the element order", () => {
    const document = codec.parse(PART);
    fingerPart(document.getElementsByTagName("part")[0], () => "1");
    const stems = Array.from(document.getElementsByTagName("stem"), (stem) => stem.textContent);
    expect(stems).toEqual(["down", "down", "down", "down", "down", "up", "down", "down"]);
    const last = Array.from(document.getElementsByTagName("note")).at(-1)!;
    const order = Array.from(last.childNodes).filter((n) => n.nodeType === 1).map((n) => (n as Element).localName);
    expect(order).toEqual(["pitch", "duration", "type", "stem", "notations", "lyric"]);
    const notations = last.getElementsByTagName("notations")[0];
    expect(notations.getElementsByTagName("staccato")).toHaveLength(1);
    expect(notations.getElementsByTagName("fingering")[0].getAttribute("placement")).toBe("above");
  });
});

describe("transformPartMusicXml", () => {
  const trumpet = { ordinal: 1, name: "Trompete", instruments: [{ id: "bb-trumpet", soundId: "brass.trumpet.bflat", longName: "Trompete", shortName: "Tpt." }] };
  const flute = { ordinal: 2, name: "Flauta", instruments: [{ id: "flute", soundId: "wind.flutes.flute", longName: "Flauta", shortName: "Fl." }] };

  it("gives pirata parts positions by default, and others nothing", () => {
    const { musicXml, report } = transformPartMusicXml(PART, trumpet, DEFAULT_FORMATTING_PROFILE, codec);
    // Written C4 is open (position 1), D4 is 1-3 (6), F4 is 1 (3).
    expect(fingeringsOf(codec.parse(musicXml))).toEqual(["1", null, "1", "6", null, null, null, null, "3"]);
    expect(report.fingerings[0].fingered).toBe(4);
    const plain = transformPartMusicXml(PART, flute, DEFAULT_FORMATTING_PROFILE, codec);
    expect(plain.report.fingerings).toEqual([]);
    expect(fingeringsOf(codec.parse(plain.musicXml)).every((f) => f === null)).toBe(true);
  });

  it("preserves staff directions when replacing fingerings with the default profile", () => {
    const marked = PART.replace(note("C", 4), `
      <direction placement="above"><direction-type><words>Solo</words></direction-type></direction>
      <direction placement="above"><direction-type><words>2x</words></direction-type></direction>
      ${note("C", 4, "<notations><technical><fingering>0</fingering></technical></notations>")}
    `);
    const { musicXml } = transformPartMusicXml(marked, trumpet, DEFAULT_FORMATTING_PROFILE, codec);
    const formatted = codec.parse(musicXml);
    expect(Array.from(formatted.getElementsByTagName("words"), ({ textContent }) => textContent)).toEqual(["Solo", "2x"]);
    expect(Array.from(formatted.getElementsByTagName("fingering"), ({ textContent }) => textContent)).toEqual(["1", "1", "6", "3"]);
  });

  it("follows the profile: valves, and fingerings off for one part", () => {
    const profile = zFormattingProfile.parse({ profileVersion: 1, fingering: { notation: "valves" }, parts: { Outro: { fingering: { enabled: false } } } });
    const valves = transformPartMusicXml(PART, trumpet, profile, codec);
    expect(fingeringsOf(codec.parse(valves.musicXml))).toEqual(["0", null, "0", "13", null, null, null, null, "1"]);
    const off = transformPartMusicXml(PART, { ...trumpet, name: "Outro" }, profile, codec);
    expect(off.report.fingerings).toEqual([]);
  });

  it("keeps the file's own fingerings and generates none with the file notation", () => {
    // The arranger wrote "5" over the first note.
    const written = PART.replace(note("C", 4), note("C", 4, "<notations><technical><fingering>5</fingering></technical></notations>"));
    const generated = transformPartMusicXml(written, trumpet, DEFAULT_FORMATTING_PROFILE, codec);
    expect(fingeringsOf(codec.parse(generated.musicXml))[0]).toBe("1");
    const profile = zFormattingProfile.parse({ profileVersion: 1, parts: { "#1": { fingering: { notation: "file" } } } });
    const file = transformPartMusicXml(written, trumpet, profile, codec);
    expect(fingeringsOf(codec.parse(file.musicXml))).toEqual(["5", null, null, null, null, null, null, null, null]);
    expect(file.report.fingerings).toEqual([]);
    expect(file.report.cleanup.parts.map((part) => part.fingerings)).toEqual([0]);
  });

  it("formats a part as the instrument it is filed under, whatever the file declares", () => {
    const asTrumpet = transformPartMusicXml(PART, flute, DEFAULT_FORMATTING_PROFILE, codec, "trompete pirata");
    expect(fingeringsOf(codec.parse(asTrumpet.musicXml))).toEqual(["1", null, "1", "6", null, null, null, null, "3"]);
    const asFlute = transformPartMusicXml(PART, trumpet, DEFAULT_FORMATTING_PROFILE, codec, "flauta");
    expect(asFlute.report.fingerings).toEqual([]);
    // The written notes are left as they are.
    const pitches = (xml: string) => [...xml.matchAll(/<step>(\w)<\/step>/g)].map((m) => m[1]);
    expect(pitches(asTrumpet.musicXml)).toEqual(pitches(PART));
  });

  it("injects written Portuguese note names for woodwinds only when notation is notes, respecting ties and enharmonics", () => {
    const woodwindScore = (transposeXml: string, notesXml: string) =>
      `<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Woodwind</part-name></score-part></part-list>
<part id="P1"><measure number="1"><attributes><divisions>1</divisions>${transposeXml}</attributes>${notesXml}</measure></part></score-partwise>`;

    const noteAlter = (step: string, alter: number | null, octave: number, extra = "") =>
      `<note><pitch><step>${step}</step>${alter === null ? "" : `<alter>${alter}</alter>`}<octave>${octave}</octave></pitch><duration>1</duration>${extra}<type>quarter</type><stem>up</stem></note>`;

    const notesProfile = zFormattingProfile.parse({ profileVersion: 1, fingering: { notation: "notes" } });

    // Concert flute: written Bb4 -> Sib; F#4 -> Fá#; Gb4 -> Solb; tied C5 -> Dó then null.
    const fluteXml = woodwindScore(
      "",
      noteAlter("B", -1, 4) +
        noteAlter("F", 1, 4) +
        noteAlter("G", -1, 4) +
        noteAlter("C", null, 5, '<tie type="start"/>') +
        noteAlter("C", null, 5, '<tie type="stop"/>'),
    );
    // Opt-in: default profile leaves flute untouched.
    expect(fingeringsOf(codec.parse(transformPartMusicXml(fluteXml, flute, DEFAULT_FORMATTING_PROFILE, codec).musicXml)))
      .toEqual([null, null, null, null, null]);

    const fluteRes = transformPartMusicXml(fluteXml, flute, notesProfile, codec);
    expect(fingeringsOf(codec.parse(fluteRes.musicXml))).toEqual(["Sib", "Fá#", "Solb", "Dó", null]);
    expect(fluteRes.report.fingerings[0]).toEqual({ partId: "P1", fingered: 4, unfingered: 0 });

    // Bb soprano sax: written C4 (sounding Bb3) -> Dó.
    const soprano = { ordinal: 5, name: "Sax Soprano", instruments: [{ id: "soprano-saxophone", soundId: "wind.reed.saxophone.soprano", longName: "Sax Soprano", shortName: "S. Sax" }] };
    const sopranoXml = woodwindScore("<transpose><diatonic>-1</diatonic><chromatic>-2</chromatic></transpose>", noteAlter("C", null, 4));
    expect(fingeringsOf(codec.parse(transformPartMusicXml(sopranoXml, soprano, notesProfile, codec).musicXml))).toEqual(["Dó"]);

    // Bb tenor sax: written C4 (sounding Bb2) -> Dó.
    const tenor = { ordinal: 3, name: "Sax Tenor", instruments: [{ id: "tenor-saxophone", soundId: "wind.reed.saxophone.tenor", longName: "Sax Tenor", shortName: "T. Sax" }] };
    const tenorXml = woodwindScore("<transpose><diatonic>-1</diatonic><chromatic>-2</chromatic><octave-change>-1</octave-change></transpose>", noteAlter("C", null, 4));
    expect(fingeringsOf(codec.parse(transformPartMusicXml(tenorXml, tenor, notesProfile, codec).musicXml))).toEqual(["Dó"]);

    // Eb alto sax: written G4 (sounding Bb3) -> Sol.
    const alto = { ordinal: 4, name: "Sax Alto", instruments: [{ id: "alto-saxophone", soundId: "wind.reed.saxophone.alto", longName: "Sax Alto", shortName: "A. Sax" }] };
    const altoXml = woodwindScore("<transpose><diatonic>-5</diatonic><chromatic>-9</chromatic></transpose>", noteAlter("G", null, 4));
    expect(fingeringsOf(codec.parse(transformPartMusicXml(altoXml, alto, notesProfile, codec).musicXml))).toEqual(["Sol"]);

    // Brass part with notation: "notes" gets nothing.
    expect(transformPartMusicXml(PART, trumpet, notesProfile, codec).report.fingerings).toEqual([]);

    // Per-part enabled: false suppresses woodwind notes.
    const disabledProfile = zFormattingProfile.parse({
      profileVersion: 1,
      fingering: { notation: "notes" },
      parts: { "#2": { fingering: { enabled: false } } },
    });
    expect(transformPartMusicXml(fluteXml, flute, disabledProfile, codec).report.fingerings).toEqual([]);

    // Dedup: existing <fingering> when cleanup.fingerings is false is not duplicated.
    const noCleanProfile = zFormattingProfile.parse({
      profileVersion: 1,
      fingering: { notation: "notes" },
      cleanup: { fingerings: false },
    });
    const preAnnotated = woodwindScore("", noteAlter("B", -1, 4, "<notations><technical><fingering>Sib</fingering></technical></notations>"));
    const dedupDoc = codec.parse(transformPartMusicXml(preAnnotated, flute, noCleanProfile, codec).musicXml);
    expect(dedupDoc.getElementsByTagName("fingering")).toHaveLength(1);
  });
});
