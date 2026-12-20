import type { PartData } from "../../../types/docs";
import type { FormattingProfile } from "../../../types/formattingProfile";
import { plainInstrument, type Instrument } from "../../../types/instrument";
import type { MusicXmlExport, Part } from "../browserScore/types";
import { chosenFamily, detectPartInstrument } from "../instruments";
import { keyedByOrdinal, partKey, partOverride, resolvePartFormatting } from "./profile";
import type { PartChoice } from "./renderForUpload";

type CatalogPart = Pick<Part, "ordinal" | "name"> & Partial<Pick<Part, "instruments">>;

const comparable = (name: string) => name
  .normalize("NFD").replace(/\p{M}/gu, "")
  .replace(/♭/g, "b").toLowerCase()
  .replace(/[_\-.]/g, " ").replace(/\s+/g, " ").trim();

/**
 * Part names of old arrangements that name a key or a range rather than an instrument; their
 * staves are often another instrument's (a tenor sax on a "Bb" trumpet staff).
 */
const LEGACY_PART_NAMES: Readonly<Record<string, Instrument>> = {
  "c clavg": "flauta",
  "bb pirata": "trompete pirata",
  "bb": "sax tenor",
  "eb": "sax alto",
  "alto": "sax alto",
};

/**
 * Older uploads stored lowercased or renamed labels ("pete pirata", "bombardino") rather than
 * the file's part names ("PETE PIRATA", "Euphonium"). Pair each saved part with the catalog by
 * exact name, then by name ignoring case and accents, then by instrument. Each step accepts only
 * one-to-one pairs, so two candidates on either side leave the part unmatched. The `first` parts
 * are paired before the others: an old export could save a plain and a pirata trumpet or trombone
 * drawn from the file's only part for it.
 */
export function matchStoredParts<P extends CatalogPart>(
  stored: readonly Pick<PartData, "name" | "instrument">[],
  catalog: readonly P[],
  first: (index: number) => boolean = () => true,
): Map<number, P> {
  const matched = new Map<number, P>();
  const used = new Set<number>();
  const instrumentOf = (part: P) => LEGACY_PART_NAMES[comparable(part.name)] ??
    (part.instruments ? detectPartInstrument({ name: part.name, instruments: part.instruments }).instrument : null);
  const keys: [(part: Pick<PartData, "name" | "instrument">) => string | null, (part: P) => string | null][] = [
    [({ name }) => name, ({ name }) => name],
    [({ name }) => comparable(name), ({ name }) => comparable(name)],
    [({ instrument }) => plainInstrument(instrument), (part) => {
      const instrument = instrumentOf(part);
      return instrument && plainInstrument(instrument);
    }],
  ];
  for (const group of [true, false]) {
    for (const [storedKey, catalogKey] of keys) {
      const open = stored.flatMap((part, index) =>
        (matched.has(index) || first(index) !== group ? [] : [{ index, key: storedKey(part) }]));
      const free = catalog.filter(({ ordinal }) => !used.has(ordinal)).map((part) => ({ part, key: catalogKey(part) }));
      for (const { index, key } of open) {
        if (key === null || open.filter((other) => other.key === key).length !== 1) {continue;}
        const candidates = free.filter((candidate) => candidate.key === key);
        if (candidates.length !== 1) {continue;}
        matched.set(index, candidates[0].part);
        used.add(candidates[0].part.ordinal);
      }
    }
  }
  return matched;
}

/**
 * Older uploads filed a trumpet or trombone with fingerings under the plain instrument and said
 * "pirata" only in the part's name.
 */
const storedInstrument = ({ name, instrument }: Pick<PartData, "name" | "instrument">): Instrument =>
  (instrument === "trompete" || instrument === "trombone") && /\bpirata\b/i.test(name)
    ? `${instrument} pirata`
    : instrument;

/**
 * Ordinals of the catalog parts whose music already has fingerings. Old uploads often filed a
 * pirata trumpet as a plain "pete" or "trompete em bb"; its fingerings are what make it one.
 */
export function fingeredOrdinals(
  exported: Pick<MusicXmlExport, "musicXml" | "parts">,
  catalog: readonly (CatalogPart & Pick<Part, "id">)[],
): Set<number> {
  const fingered = new Set<string>();
  for (const [, id, body] of exported.musicXml.matchAll(/<part\s+id="([^"]+)"[^>]*>([\s\S]*?)<\/part>/g)) {
    if (/<fingering[\s>]/.test(body)) {fingered.add(id);}
  }
  return new Set(catalog.filter(({ id }) => exported.parts.some((part) =>
    part.catalogPart?.id === id && fingered.has(part.id))).map(({ ordinal }) => ordinal));
}

/**
 * Parts from a saved revision, matched to the catalog opened from that revision's files. Old
 * exports saved a plain copy next to a pirata trumpet or trombone ("pete" and "pete pirata"); the
 * plain copy is left out when it is the pirata's namesake or has no part of its own in the file, and
 * so is a second name saved for an instrument whose part is already paired.
 */
export function positionConversionParts(
  saved: readonly PartData[],
  catalog: readonly CatalogPart[],
  storedProfile: FormattingProfile,
  /** Catalog parts whose music has fingerings (`fingeredOrdinals`). */
  fingered: ReadonlySet<number> = new Set(),
) {
  const pirataOf = (part: PartData) => saved.filter((other) =>
    (part.instrument === "trompete" || part.instrument === "trombone") &&
    storedInstrument(part) === part.instrument && storedInstrument(other) === `${part.instrument} pirata`);
  const pirataName = (name: string) => comparable(name).replace(/\b(com )?pirata\b/, "").trim();
  const dropped = saved.filter((part) =>
    pirataOf(part).some((pirata) => pirataName(pirata.name) === comparable(part.name)));
  const stored = saved.filter((part) => !dropped.includes(part));
  const profile = keyedByOrdinal(storedProfile, catalog);
  const overrides = { ...profile.parts };
  const choices: PartChoice[] = [];
  const untouched = new Map<number, PartData>();
  /** Saved parts with no catalog pair that are copied as they are. */
  const unmatched: PartData[] = [];
  const legacyTrumpets = new Map<number, PartData>();
  const converts = (original: PartData, part?: CatalogPart, instrument = storedInstrument(original)) => {
    const family = chosenFamily(instrument);
    const { fingering } = resolvePartFormatting(profile, part ?? { name: original.name, ordinal: -1 });
    const off = fingering.enabled === false ||
      (fingering.enabled === "byInstrument" && (instrument === "trompete" || instrument === "trombone"));
    // A slide part isn't a valve part just because both can display piratas.
    const valved = family === "trumpet" || family === "tuba" || family === "euphonium" ||
      (family === "trombone" && fingering.notation === "valves");
    return valved && !off;
  };
  // Piratas first: the plain copy beside a pirata is the one left out.
  const pairs = matchStoredParts(stored, catalog,
    (index) => converts(stored[index]) || storedInstrument(stored[index]).endsWith(" pirata"));
  for (const [index, original] of stored.entries()) {
    const part = pairs.get(index);
    const filed = storedInstrument(original);
    const instrument = filed === "trompete" && part && fingered.has(part.ordinal) ? "trompete pirata" : filed;
    const family = chosenFamily(instrument);
    const convert = converts(original, part, instrument);
    if (!part) {
      // A part that would be re-engraved must never be drawn from the wrong music.
      if (convert) {throw new Error(`Não foi possível identificar a parte “${original.name}” sem ambiguidade.`);}
      // A plain copy of a pirata, or a second name for an instrument whose part was already
      // paired ("flauta" beside "flauta transversal"), has no music of its own in the file.
      const paired = (other: PartData) => other !== original && plainInstrument(other.instrument) === plainInstrument(original.instrument) &&
        pairs.has(stored.indexOf(other));
      (pirataOf(original).length || stored.some(paired) ? dropped : unmatched).push(original);
      continue;
    }
    if (family === "trumpet" && convert) {legacyTrumpets.set(part.ordinal, original);}
    choices.push({ ordinal: part.ordinal, name: original.name, instrument, ...(convert ? { fingerings: true } : {}) });
    if (!convert) {
      untouched.set(part.ordinal, original);
      continue;
    }
    const override = partOverride(profile, part);
    overrides[partKey(part)] = {
      ...override,
      cleanup: { ...override.cleanup, fingerings: true, staffText: false },
      fingering: { ...override.fingering, enabled: true, notation: "positions" },
    };
  }
  return { profile: { ...profile, parts: overrides }, choices, untouched, unmatched, dropped, legacyTrumpets };
}
