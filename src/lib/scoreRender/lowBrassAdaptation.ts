// Low-brass adaptation (ticket 055, task 016): a tuba part turned into a bombardino or tuba E♭
// part. Every note keeps its sounding pitch, except notes the target's 3-valve fingering table
// cannot reach, which move by whole octaves until they fit. Only `<octave>` changes, so spelling
// and accidentals stay as written. DOM Level 2 only, like cleanup.ts and tubaNotation.ts.
import { chosenInstrumentSettings } from "../instruments";
import { writtenMidi } from "./fingering";
import { rewritePartInstrument } from "./instrumentXml";
import type { XmlCodec } from "./partTransform";
import { applyTubaNotation } from "./tubaNotation";

export type LowBrassTarget = "bombardino" | "tuba eb";

export type AdaptationReport = {
  /** Notes moved by one or more octaves (counted before merging). */
  moved: number;
  /** Pitched notes in the part (rests and unpitched notes are not counted). */
  total: number;
  /** Chord notes dropped because they landed on a pitch the chord already had. */
  merged: number;
  /** Lowest and highest sounding MIDI pitch after the adaptation; null without pitched notes. */
  lowest: number | null;
  highest: number | null;
};

const browserCodec: XmlCodec = {
  parse: (text) => new DOMParser().parseFromString(text, "application/xml"),
  serialize: (document) => new XMLSerializer().serializeToString(document),
};

const elements = (parent: Node): Element[] =>
  Array.from(parent.childNodes).filter((node): node is Element => node.nodeType === 1);
const named = (parent: Element, name: string) => elements(parent).filter((element) => element.localName === name);
const child = (parent: Element, name: string) => named(parent, name)[0] ?? null;

/**
 * The sounding MIDI range the target reaches: its 3-valve fingering table (C-indexed) less the
 * table transposition.
 */
export function soundingRange(target: LowBrassTarget): { low: number; high: number } {
  const settings = chosenInstrumentSettings(target, null);
  const valves = settings?.fingering?.valves;
  if (!settings || !valves) {throw new Error(`No fingering table for ${target}.`);}
  const indexes = Object.keys(valves).map(Number);
  return {
    low: Math.min(...indexes) - settings.transpositionForTable,
    high: Math.max(...indexes) - settings.transpositionForTable,
  };
}

/** The id of the part adapted for `target`. */
export const adaptedPartId = (target: LowBrassTarget): string =>
  `P-adapt-${target === "tuba eb" ? "tuba-eb" : "bombardino"}`;

/** The semitones a sounding pitch moves by (whole octaves) to fit the range. */
function octaveShift(sounding: number, range: { low: number; high: number }): number {
  let shift = 0;
  while (sounding + shift < range.low) {shift += 12;}
  while (sounding + shift > range.high) {shift -= 12;}
  return shift;
}

type TieType = "start" | "stop";
const tieTypes = (note: Element): Set<TieType> => {
  const types = new Set<TieType>();
  const tied = named(note, "notations").flatMap((notations) => named(notations, "tied"));
  for (const tie of [...named(note, "tie"), ...tied]) {
    const type = tie.getAttribute("type");
    if (type === "start" || type === "stop") {types.add(type);}
  }
  return types;
};

// <note> children that follow <tie>, and <notations>.
const AFTER_TIE = ["instrument", "footnote", "level", "voice", "type", "dot", "accidental", "time-modification", "stem", "notehead", "notehead-text", "staff", "beam", "notations", "lyric", "play", "listen"];
const AFTER_NOTATIONS = ["lyric", "play", "listen"];
const insertBefore = (parent: Element, node: Element, followers: readonly string[]) => {
  const next = elements(parent).find((element) => followers.includes(element.localName));
  parent.insertBefore(node, next ?? null);
};

/** Give `note` a tie (sound and notation) of `type`. */
function addTie(note: Element, type: TieType) {
  const document = note.ownerDocument;
  const tie = document.createElement("tie");
  tie.setAttribute("type", type);
  insertBefore(note, tie, AFTER_TIE);
  let notations = child(note, "notations");
  if (!notations) {
    notations = document.createElement("notations");
    insertBefore(note, notations, AFTER_NOTATIONS);
  }
  const tied = document.createElement("tied");
  tied.setAttribute("type", type);
  notations.appendChild(tied);
}

/**
 * Drop chord notes that share a pitch, keeping one per pitch: the one with the most ties (the
 * earliest on a tie). The kept note takes any tie the dropped ones had. When the chord's first
 * note goes, the next note becomes the first: it loses `<chord/>` and takes the duration.
 */
function mergeUnisons(chord: Element[], midi: Map<Element, number>): number {
  const byPitch = new Map<number, Element[]>();
  for (const note of chord) {
    const pitch = midi.get(note)!;
    byPitch.set(pitch, [...(byPitch.get(pitch) ?? []), note]);
  }
  let dropped = 0;
  for (const notes of byPitch.values()) {
    if (notes.length < 2) {continue;}
    const keep = notes.reduce((best, note) => (tieTypes(note).size > tieTypes(best).size ? note : best));
    const kept = tieTypes(keep);
    for (const note of notes) {
      if (note === keep) {continue;}
      for (const type of tieTypes(note)) {
        if (!kept.has(type)) {
          addTie(keep, type);
          kept.add(type);
        }
      }
      const parent = note.parentNode as Element;
      if (!child(note, "chord")) {
        // The chord's first note: the next chord note takes its place.
        let next = note.nextSibling;
        while (next && next.nodeType !== 1) {next = next.nextSibling;}
        const promoted = next as Element | null;
        const marker = promoted && promoted.localName === "note" ? child(promoted, "chord") : null;
        if (promoted && marker) {
          promoted.removeChild(marker);
          const duration = child(note, "duration");
          if (duration) {
            const own = child(promoted, "duration");
            if (own) {promoted.removeChild(own);}
            const copy = duration.cloneNode(true) as Element;
            // <duration> follows <grace>/<cue>/<pitch>; it comes before <tie>.
            insertBefore(promoted, copy, ["tie", ...AFTER_TIE]);
          }
        }
      }
      parent.removeChild(note);
      dropped++;
    }
  }
  return dropped;
}

/**
 * Move one `<part>`'s out-of-range notes by whole octaves into the target's range, in place.
 * Sounding pitch is the written pitch plus `transposeSemitones`. Tie chains move together, by
 * the shift of the chain's first note. Chord notes that end on the same pitch are merged.
 */
export function adaptPartElement(part: Element, target: LowBrassTarget, transposeSemitones: number): AdaptationReport {
  const range = soundingRange(target);
  const report: AdaptationReport = { moved: 0, total: 0, merged: 0, lowest: null, highest: null };
  // Open tie chains: staff and original written pitch → the chain's shift.
  const chains = new Map<string, number>();
  const finalMidi = new Map<Element, number>();
  const chords: Element[][] = [];

  for (const measure of named(part, "measure")) {
    let chord: Element[] = [];
    const close = () => {
      if (chord.length > 1) {chords.push(chord);}
      chord = [];
    };
    for (const element of elements(measure)) {
      if (element.localName !== "note") {
        if (element.localName === "backup" || element.localName === "forward") {close();}
        continue;
      }
      if (!child(element, "chord")) {close();}
      const midi = writtenMidi(element);
      if (midi === null) {continue;}
      report.total++;
      const key = `${child(element, "staff")?.textContent?.trim() ?? "1"}:${midi}`;
      const ties = tieTypes(element);
      const chained = ties.has("stop") ? chains.get(key) : undefined;
      const shift = chained ?? octaveShift(midi + transposeSemitones, range);
      if (ties.has("start")) {chains.set(key, shift);} else if (ties.has("stop")) {chains.delete(key);}
      if (shift !== 0) {
        const octave = child(child(element, "pitch")!, "octave");
        if (octave) {octave.textContent = String(Number(octave.textContent?.trim() ?? 0) + shift / 12);}
        report.moved++;
      }
      finalMidi.set(element, midi + shift);
      chord.push(element);
    }
    close();
  }

  for (const chord of chords) {
    const dropped = mergeUnisons(chord, finalMidi);
    report.merged += dropped;
  }
  for (const measure of named(part, "measure")) {
    for (const note of named(measure, "note")) {
      const midi = finalMidi.get(note);
      if (midi === undefined) {continue;}
      const sounding = midi + transposeSemitones;
      report.lowest = report.lowest === null ? sounding : Math.min(report.lowest, sounding);
      report.highest = report.highest === null ? sounding : Math.max(report.highest, sounding);
    }
  }
  return report;
}

/** Rename ids of a copied part (`P1`, `P1-I1`) to the new part's id. */
function renameIds(root: Element, from: string, to: string) {
  for (const element of [root, ...Array.from(root.getElementsByTagName("*"))]) {
    const id = element.getAttribute("id");
    if (id === from) {element.setAttribute("id", to);}
    else if (id?.startsWith(`${from}-`)) {element.setAttribute("id", to + id.slice(from.length));}
  }
}

/** Insert `node` after `anchor` and after any adapted part already placed right after it. */
function insertAfterAdapted(anchor: Element, node: Element, localName: string) {
  let next: Node | null = anchor.nextSibling;
  for (;;) {
    while (next && next.nodeType !== 1) {next = next.nextSibling;}
    const element = next as Element | null;
    if (!element || element.localName !== localName || !element.getAttribute("id")?.startsWith("P-adapt-")) {break;}
    next = element.nextSibling;
  }
  anchor.parentNode!.insertBefore(node, next);
}

/**
 * Add a part for `target` to a full-score MusicXML, adapted from the part `sourcePartId`: a copy
 * written at concert pitch in bass clef, renamed as the target instrument, with the notes out of
 * its range moved by octaves. No other part changes.
 */
export function adaptLowBrass(
  fullScoreXml: string,
  sourcePartId: string,
  target: LowBrassTarget,
  codec: XmlCodec = browserCodec,
): { musicXml: string; partId: string; report: AdaptationReport } {
  const document = codec.parse(fullScoreXml);
  const root = document.documentElement;
  const partList = child(root, "part-list");
  const scorePart = partList && named(partList, "score-part").find((element) => element.getAttribute("id") === sourcePartId);
  const body = named(root, "part").find((element) => element.getAttribute("id") === sourcePartId);
  if (!scorePart || !body) {throw new Error(`Part ${sourcePartId} not found in the MusicXML.`);}
  const partId = adaptedPartId(target);
  if (named(root, "part").some((element) => element.getAttribute("id") === partId)) {
    throw new Error(`The MusicXML already has a part ${partId}.`);
  }

  const newScorePart = scorePart.cloneNode(true) as Element;
  const newBody = body.cloneNode(true) as Element;
  renameIds(newScorePart, sourcePartId, partId);
  renameIds(newBody, sourcePartId, partId);
  insertAfterAdapted(scorePart, newScorePart, "score-part");
  insertAfterAdapted(body, newBody, "part");

  // Concert pitch in bass clef: the tuba notation's re-spelling to no transposition (written =
  // sounding), every clef an F clef; then the octave its F8vb clef adds is taken off.
  applyTubaNotation(newBody, { tuning: "Bb", mode: "concert-octave", nativeTranspose: 0, canResetInstrument: true });
  for (const clef of Array.from(newBody.getElementsByTagName("clef"))) {
    for (const change of named(clef, "clef-octave-change")) {clef.removeChild(change);}
  }
  // Brass in bass clef sound as written, so no <transpose> is written back.
  rewritePartInstrument(document, partId, target);
  const report = adaptPartElement(newBody, target, 0);
  return { musicXml: codec.serialize(document), partId, report };
}

/** Whether a MusicXML part id is an adapted part's (`adaptedPartId`). */
export const isAdaptedPartId = (id: string | null | undefined): boolean => !!id?.startsWith("P-adapt-");

/**
 * The adapted parts of `adaptedXml` (made by `adaptLowBrass` from the same score) copied into
 * `fullScoreXml`, each after the part it was adapted from, as in `adaptedXml`. A part whose
 * source is not in `fullScoreXml` goes last. Parts with the same id are replaced.
 */
export function withAdaptedParts(
  fullScoreXml: string,
  adaptedXml: string,
  codec: XmlCodec = browserCodec,
  /** Only these adapted parts (by MusicXML part id); all of them when left out. */
  only?: readonly string[],
): string {
  const from = codec.parse(adaptedXml).documentElement;
  const adapted = (parent: Element | null, name: string) =>
    parent ? named(parent, name).filter((element) => isAdaptedPartId(element.getAttribute("id")) &&
      (!only || only.includes(element.getAttribute("id") ?? ""))) : [];
  const fromList = child(from, "part-list");
  if (!adapted(fromList, "score-part").length) {return fullScoreXml;}
  const document = codec.parse(fullScoreXml);
  const root = document.documentElement;
  const list = child(root, "part-list");
  if (!list) {return fullScoreXml;}
  const copy = (source: Element, parent: Element, name: string) => {
    const id = source.getAttribute("id");
    for (const existing of named(parent, name).filter((element) => element.getAttribute("id") === id)) {parent.removeChild(existing);}
    // The source part: the closest earlier sibling that is not an adapted part.
    let previous = source.previousSibling;
    while (previous && (previous.nodeType !== 1 || (previous as Element).localName !== name || isAdaptedPartId((previous as Element).getAttribute("id")))) {
      previous = previous.previousSibling;
    }
    const anchorId = (previous as Element | null)?.getAttribute("id");
    const anchor = named(parent, name).find((element) => element.getAttribute("id") === anchorId);
    const node = document.importNode(source, true);
    if (anchor) {insertAfterAdapted(anchor, node, name);}
    else {
      // Last: after the last element of its kind.
      const last = named(parent, name).at(-1);
      parent.insertBefore(node, last ? last.nextSibling : null);
    }
  };
  for (const scorePart of adapted(fromList, "score-part")) {copy(scorePart, list, "score-part");}
  for (const body of adapted(from, "part")) {copy(body, root, "part");}
  return codec.serialize(document);
}
