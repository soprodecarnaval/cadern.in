import type { PartData } from "../../../types/docs";
import type { FormattingProfile } from "../../../types/formattingProfile";
import { plainInstrument, type Instrument } from "../../../types/instrument";
import type { Part } from "../browserScore/types";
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
 * Parts from a saved revision, matched to the catalog opened from that revision's files. Old
 * exports saved a plain copy next to a pirata trumpet or trombone ("pete" and "pete pirata"); the
 * plain copy is left out when it is the pirata's namesake or has no part of its own in the file, and
 * so is a second name saved for an instrument whose part is already paired.
 *
 * With `sameMusic`, a trumpet in valves beside one in positions with the same notes is that one's
 * old pirata: the positions page stays as saved and carries it, instead of both being in positions.
 */
export function positionConversionParts(
  saved: readonly PartData[],
  catalog: readonly CatalogPart[],
  storedProfile: FormattingProfile,
  sameMusic: (ordinal: number, otherOrdinal: number) => boolean = () => false,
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
  /** The saved part each converted catalog part redraws. */
  const converted = new Map<number, PartData>();
  const converts = (original: PartData, part?: CatalogPart, instrument = storedInstrument(original)) => {
    // Already on positions, or without a pirata: there is no old one to convert or to keep.
    if (original.fingeringNotation === "positions" || original.fingeringNotation === "none") {return false;}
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
  const trumpets = (notation: PartData["fingeringNotation"]) => stored.flatMap((original, index) => {
    const part = pairs.get(index);
    return part && chosenFamily(original.instrument) === "trumpet" && original.fingeringNotation === notation ? [{ original, part }] : [];
  });
  /** Only one-to-one twins: with a third trumpet on the same notes, which one goes with which is a guess. */
  const oldPages = new Set<PartData>();
  const twinsOf = (part: CatalogPart, notation: "valves" | "positions") =>
    trumpets(notation).filter((other) => sameMusic(part.ordinal, other.part.ordinal));
  for (const { original, part } of trumpets("valves")) {
    if (!converts(original, part)) {continue;}
    const twins = twinsOf(part, "positions");
    if (twins.length !== 1 || twinsOf(twins[0].part, "valves").length !== 1) {continue;}
    legacyTrumpets.set(twins[0].part.ordinal, original);
    oldPages.add(original);
  }
  for (const [index, original] of stored.entries()) {
    if (oldPages.has(original)) {
      dropped.push(original);
      continue;
    }
    const part = pairs.get(index);
    const filed = storedInstrument(original);
    // A trumpet whose notation is unknown is taken as an old pirata: old uploads saved many as plain "pete".
    const instrument = filed === "trompete" && part ? "trompete pirata" : filed;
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
    converted.set(part.ordinal, original);
    const override = partOverride(profile, part);
    overrides[partKey(part)] = {
      ...override,
      cleanup: { ...override.cleanup, fingerings: true, staffText: false, fingeringText: true },
      fingering: { ...override.fingering, enabled: true, notation: "positions" },
    };
  }
  return { profile: { ...profile, parts: overrides }, choices, untouched, unmatched, dropped, legacyTrumpets, converted };
}
