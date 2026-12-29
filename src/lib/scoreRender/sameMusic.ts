import type { MusicXmlExport } from "../browserScore/types";

const elements = (parent: Element, name?: string): Element[] =>
  Array.from(parent.childNodes).filter((node): node is Element => node.nodeType === 1 && (!name || (node as Element).localName === name));
const child = (parent: Element, name: string): Element | undefined => elements(parent, name)[0];
const text = (parent: Element | undefined, name: string) => (parent && child(parent, name)?.textContent?.trim()) ?? "";

/**
 * The notes of one MusicXML part, comparable between parts: measure, onset, length, written pitch,
 * grace and ties, plus the transposition. Fingerings, texts, rests and voices are left out.
 */
function notesOf(part: Element): string[] {
  const notes: string[] = [];
  let divisions = 1;
  let transpose = "";
  for (const [measureIndex, measure] of elements(part, "measure").entries()) {
    const inMeasure: string[] = [];
    let cursor = 0;
    let onset = 0;
    for (const element of elements(measure)) {
      const length = Number(text(element, "duration")) / divisions;
      if (element.localName === "attributes") {
        divisions = Number(text(element, "divisions")) || divisions;
        const change = child(element, "transpose");
        if (change) {transpose = `${Number(text(change, "chromatic")) + 12 * Number(text(change, "octave-change"))}`;}
      } else if (element.localName === "backup") {
        cursor -= length;
      } else if (element.localName === "forward") {
        cursor += length;
      } else if (element.localName === "note") {
        // A chord's other notes start with its first one.
        if (!child(element, "chord")) {
          onset = cursor;
          cursor += length;
        }
        if (child(element, "rest")) {continue;}
        const pitch = child(element, "pitch");
        const ties = elements(element, "tie").map((tie) => tie.getAttribute("type")).sort();
        inMeasure.push(JSON.stringify([
          measureIndex, onset.toFixed(4), length.toFixed(4), text(pitch, "step"), Number(text(pitch, "alter")), text(pitch, "octave"),
          child(element, "grace") ? text(element, "type") : "", ties, transpose,
        ]));
      }
    }
    notes.push(...inMeasure.sort());
  }
  return notes;
}

/**
 * Whether two catalog parts have the same notes in the exported full score. A part that isn't
 * exactly one of its parts, or has no notes, is never the same as another.
 */
export function samePartMusic(
  exported: Pick<MusicXmlExport, "musicXml" | "parts">,
  parse = (xml: string) => new DOMParser().parseFromString(xml, "application/xml"),
): (partId: string, otherId: string) => boolean {
  const parts = elements(parse(exported.musicXml).documentElement, "part");
  const notes = (partId: string) => {
    const sources = exported.parts.filter(({ catalogPart }) => catalogPart?.id === partId);
    const part = sources.length === 1 ? parts.find((element) => element.getAttribute("id") === sources[0].id) : undefined;
    return part ? notesOf(part) : [];
  };
  return (partId, otherId) => {
    const own = notes(partId);
    return own.length > 0 && JSON.stringify(own) === JSON.stringify(notes(otherId));
  };
}
