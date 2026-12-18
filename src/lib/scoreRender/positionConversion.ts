import type { PartData } from "../../../types/docs";
import type { FormattingProfile } from "../../../types/formattingProfile";
import type { Part } from "../browserScore/types";
import { chosenFamily } from "../instruments";
import { keyedByOrdinal, partKey, partOverride, resolvePartFormatting } from "./profile";
import type { PartChoice } from "./renderForUpload";

/** Parts from a saved revision, matched to the catalog opened from that revision's files. */
export function positionConversionParts(
  stored: readonly PartData[],
  catalog: readonly Pick<Part, "ordinal" | "name">[],
  storedProfile: FormattingProfile,
) {
  const profile = keyedByOrdinal(storedProfile, catalog);
  const overrides = { ...profile.parts };
  const choices: PartChoice[] = [];
  const untouched = new Map<number, PartData>();
  const legacyTrumpets = new Map<number, PartData>();
  const usedOrdinals = new Set<number>();
  for (const original of stored) {
    const candidates = catalog.filter(({ name }) => name === original.name);
    const [part] = candidates;
    // Old exports may need manual mapping. A name that could identify more than
    // one part must never silently attach a legacy trumpet to the wrong music.
    if (candidates.length !== 1 || !part || usedOrdinals.has(part.ordinal)) {
      throw new Error(`Não foi possível identificar a parte “${original.name}” sem ambiguidade.`);
    }
    usedOrdinals.add(part.ordinal);
    const family = chosenFamily(original.instrument);
    const { fingering } = resolvePartFormatting(profile, part);
    const off = fingering.enabled === false ||
      (fingering.enabled === "byInstrument" && (original.instrument === "trompete" || original.instrument === "trombone"));
    // A slide part isn't a valve part just because both can display piratas.
    const valved = family === "trumpet" || family === "tuba" || family === "euphonium" ||
      (family === "trombone" && fingering.notation === "valves");
    const convert = valved && !off;
    if (family === "trumpet") {legacyTrumpets.set(part.ordinal, original);}
    choices.push({ ordinal: part.ordinal, name: original.name, instrument: original.instrument, ...(convert ? { fingerings: true } : {}) });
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
  return { profile: { ...profile, parts: overrides }, choices, untouched, legacyTrumpets };
}
