import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import { describe, expect, it } from "vitest";
import { PART_MAP_FIELD, readPartMap, withPartMap } from "./musicXmlPartMap";

const parse = (text: string) => new DOMParser().parseFromString(text, "application/xml") as unknown as Document;
const serialize = (document: Document) => new XMLSerializer().serializeToString(document as never);
const codec = { parse, serialize };

const score = (identification = "") => `<?xml version="1.0"?>
<score-partwise version="4.0"><work><work-title>Cilada</work-title></work>${identification}
<part-list><score-part id="P1"><part-name>Flauta</part-name></score-part><score-part id="P2"><part-name>Bb</part-name></score-part></part-list>
<part id="P1"><measure number="1"/></part><part id="P2"><measure number="1"/></part></score-partwise>`;
const parts = [
  { ordinal: 1, name: "FLAUTA", musicXmlParts: ["P1"] },
  { ordinal: 3, name: "SAX TENOR", musicXmlParts: ["P2"] },
];
const order = (xml: string) => Array.from(parse(xml).documentElement.childNodes)
  .filter((node) => node.nodeType === 1).map((node) => (node as Element).localName);

describe("withPartMap", () => {
  it("adds <identification> before the part list and reads back", () => {
    const xml = withPartMap(score(), parts, codec);
    expect(order(xml)).toEqual(["work", "identification", "part-list", "part", "part"]);
    expect(readPartMap(xml, codec)).toEqual({ scoreParts: [{ id: "P1", name: "Flauta" }, { id: "P2", name: "Bb" }], parts });
  });
  it("keeps the identification it has, with <miscellaneous> last, and replaces an older map", () => {
    const xml = withPartMap(score('<identification><creator type="composer">Tim Maia</creator><encoding><software>MuseScore</software></encoding></identification>'), parts, codec);
    const again = withPartMap(xml, [parts[1]], codec);
    const identification = parse(again).getElementsByTagName("identification")[0];
    expect(Array.from(identification.childNodes).filter((node) => node.nodeType === 1).map((node) => (node as Element).localName))
      .toEqual(["creator", "encoding", "miscellaneous"]);
    expect(readPartMap(again, codec)?.parts).toEqual([parts[1]]);
  });
});

describe("readPartMap", () => {
  const field = (value: string) => score(`<identification><miscellaneous><miscellaneous-field name="${PART_MAP_FIELD}">${value}</miscellaneous-field></miscellaneous></identification>`);
  it("is null without a map (revisions uploaded before it)", () => {
    expect(readPartMap(score(), codec)).toBeNull();
  });
  it("is null when a part is drawn from several, unknown or shared score parts", () => {
    expect(readPartMap(field(JSON.stringify({ ordinal: 1, name: "A", musicXmlParts: ["P1", "P2"] })), codec)).toBeNull();
    expect(readPartMap(field(JSON.stringify({ ordinal: 1, name: "A", musicXmlParts: ["P9"] })), codec)).toBeNull();
    expect(readPartMap(withPartMap(score(), [parts[0], { ...parts[1], musicXmlParts: ["P1"] }], codec), codec)).toBeNull();
    expect(readPartMap(withPartMap(score(), [parts[0], { ...parts[1], ordinal: 1 }], codec), codec)).toBeNull();
  });
  it("is null for a malformed entry", () => {
    expect(readPartMap(field("not json"), codec)).toBeNull();
    expect(readPartMap(field(JSON.stringify({ ordinal: 0, name: "A", musicXmlParts: ["P1"] })), codec)).toBeNull();
  });
});
