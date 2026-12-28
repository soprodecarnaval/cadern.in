// Which pirata a MuseScore file's parts are written with, read from its fingerings. Files from the
// plugin print what they contain, so this is what their saved pages show (029).
import { DOMParser, type Element } from "@xmldom/xmldom";
import { strFromU8, unzipSync } from "fflate";
import type { FingeringNotation, PartData } from "../../types/docs";
import { chosenFamily, detectPartInstrument } from "./instruments";

/** Written by the plugin on each score it adds piratas to; only settles fingerings that fit both notations. */
export const PIRATA_TAG = "cadernin-pirata";

type Family = NonNullable<ReturnType<typeof chosenFamily>>;
/** One part, from the full score or from a saved part score; `notation` is undefined when it can't be told. */
export type FileFingerings = { name: string; family: Family | null; notation?: FingeringNotation };

const VALVES_ONLY = /^(0|13|23|123|14|24|124|134|234|1234)$/;
const POSITIONS_ONLY = /^([4-9]|10|11)$/;
const EXTENDED_POSITION = /^([89]|10|11)$/;

/** Valves have 0 and combinations; positions have 4 to 7 (to 12 on a low tuba). 1 to 3 are in both. */
export function notationOf(texts: readonly string[], stamp?: string): FingeringNotation | undefined {
  if (!texts.length) {return "none";}
  const digits = texts.map((text) => text.replace(/\s/g, ""));
  const has = (pattern: RegExp) => digits.some((text) => pattern.test(text));
  const positions = has(POSITIONS_ONLY);
  // 12 is valves, except on a tuba that goes past the seventh position.
  const valves = has(VALVES_ONLY) || (has(/^12$/) && !has(EXTENDED_POSITION));
  if (valves !== positions) {return valves ? "valves" : "positions";}
  return !valves && (stamp === "valves" || stamp === "positions") ? stamp : undefined;
}

const children = (parent: Element, name: string) =>
  Array.from(parent.childNodes).filter((node): node is Element => node.nodeType === 1 && node.nodeName === name);
const childText = (parent: Element | undefined, name: string) =>
  (parent && children(parent, name)[0]?.textContent?.trim()) ?? "";

/** A staff's fingerings, and staff texts that are only a fingering, as older plugins wrote them. */
function fingeringTexts(staff: Element): string[] {
  const texts = (tag: string) => Array.from(staff.getElementsByTagName(tag)).map((element) => childText(element, "text"));
  return [...texts("Fingering"), ...texts("StaffText").filter((text) => /^\d{1,3}$/.test(text))];
}

function readScore(score: Element, savedPart: boolean): FileFingerings[] {
  const metaTag = (name: string) => children(score, "metaTag").find((tag) => tag.getAttribute("name") === name)?.textContent?.trim();
  const staves = children(score, "Staff");
  const parts = children(score, "Part");
  const scoreName = savedPart ? childText(score, "name") || metaTag("partName") : undefined;
  let next = 0;
  return parts.map((part) => {
    const own = staves.slice(next, next += children(part, "Staff").length);
    const instrument = children(part, "Instrument")[0];
    const name = (parts.length === 1 && scoreName) || childText(part, "trackName");
    const { instrument: detected } = detectPartInstrument({ name, instruments: [{
      id: instrument?.getAttribute("id") ?? "", soundId: childText(instrument, "instrumentId") || null,
      longName: childText(instrument, "longName"), shortName: childText(instrument, "shortName"),
    }] });
    const family = detected && chosenFamily(detected);
    // The plugin's valve option leaves the slide alone, so a stamped trombone has positions either way.
    const stamp = metaTag(PIRATA_TAG);
    return { name, family, notation: notationOf(own.flatMap(fingeringTexts), stamp && family === "trombone" ? "positions" : stamp) };
  });
}

/** Every part of the file: the full score's, then those of the part scores saved in it. */
export function readMsczFingerings(mscz: Uint8Array): FileFingerings[] {
  const files = unzipSync(mscz, { filter: ({ name }) => name.endsWith(".mscx") });
  return Object.entries(files)
    .sort(([a], [b]) => Number(a.startsWith("Excerpts/")) - Number(b.startsWith("Excerpts/")))
    .flatMap(([entry, bytes]) => {
      const document = new DOMParser().parseFromString(strFromU8(bytes), "application/xml");
      // MuseScore 3 nests the part scores in the full score; MuseScore 4 keeps them under Excerpts/.
      return Array.from(document.getElementsByTagName("Score")).flatMap((score, index) =>
        readScore(score, index > 0 || entry.startsWith("Excerpts/")));
    });
}

const comparable = (name: string) => name.normalize("NFD").replace(/\p{M}/gu, "").replace(/♭/g, "b")
  .toLowerCase().replace(/[_\-.\s]+/g, " ").trim();

/** The value every candidate agrees on. */
const agreed = (candidates: readonly FileFingerings[]) =>
  new Set(candidates.map(({ notation }) => notation)).size === 1 ? candidates[0].notation : undefined;

/**
 * A saved part's notation: from the file's part of that name, else from every part of its
 * instrument. Old files keep a trumpet with and one without pirata; the saved name says which.
 */
export function fileNotation({ name, instrument }: Pick<PartData, "name" | "instrument">, file: readonly FileFingerings[]): FingeringNotation | undefined {
  const saved = comparable(name);
  const family = chosenFamily(instrument);
  if (!family) {return undefined;}
  // Saved part scores are often named after the song too ("a_banda_PETE").
  const named = file.filter((part) => comparable(part.name) === saved || comparable(part.name).endsWith(` ${saved}`));
  const byName = named.length ? agreed(named) : undefined;
  if (byName) {return byName;}
  const same = file.filter((part) => part.family === family);
  if (/\bsem pirata\b/.test(saved)) {return same.some(({ notation }) => notation === "none") ? "none" : undefined;}
  const pirata = instrument.endsWith(" pirata") || /\bpirata\b/.test(saved);
  const candidates = pirata ? same.filter(({ notation }) => notation !== "none") : same;
  return candidates.length ? agreed(candidates) : undefined;
}
