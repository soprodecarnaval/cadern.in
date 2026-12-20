import type { FingeringOrigin, ScoreMetadata, ScoreRevisionDoc } from "../../../types/docs";
import type { Instrument } from "../../../types/instrument";
import { chosenFamily } from "../instruments";
import { loadScoreLibrary } from "../scoreEngine";
import { caderninhoPartTransform } from "./partTransform";
import { fingeredOrdinals, positionConversionParts } from "./positionConversion";
import { libraryOptionsFor, resolvePartFormatting, sheetLayoutFor } from "./profile";
import { loadReformatSource, openScoreParts } from "./reformatSource";
import { renderForUpload } from "./renderForUpload";
import type { ParsedScore } from "../parseUploadedFiles";

/** Validate one score without uploads; a second pass builds one bundle at a time. */
export async function reformatPositions(
  revision: ScoreRevisionDoc,
  metadata: ScoreMetadata,
  mode: "check" | FingeringOrigin,
  signal?: AbortSignal,
): Promise<{ kind: "unchanged" | "ready" } | { kind: "rendered"; parsed: ParsedScore }> {
  if (!revision.parts.some(({ instrument }) => chosenFamily(instrument))) {return { kind: "unchanged" };}
  const source = await loadReformatSource(revision, { signal });
  const archive = { name: `${metadata.title}.mscz`, bytes: await source.readArchive() };
  let profile = source.profile;
  let instruments = new Map<number, Instrument>();
  const library = await loadScoreLibrary({ ...libraryOptionsFor(profile), partPlayback: true, signal });
  try {
    const opened = await openScoreParts(library, archive, source.musicXml, {
      signal,
      compatibility: "allowUnverified",
      partTransform: (input) => caderninhoPartTransform(profile, undefined, (part) => instruments.get(part.ordinal))(input),
      partLayout: (part) => sheetLayoutFor(resolvePartFormatting(profile, part)),
    });
    const { session, catalog } = opened;
    try {
      // A trumpet saved as plain is a pirata when its music has fingerings.
      const fingered = revision.parts.some(({ instrument }) => instrument === "trompete")
        ? fingeredOrdinals(await session.exportMusicXml({ expectedRevision: catalog.revision, signal }), catalog.parts)
        : undefined;
      const plan = positionConversionParts(revision.parts, catalog.parts, profile, fingered);
      if (plan.choices.length === plan.untouched.size) {return { kind: "unchanged" };}
      if (mode === "check") {return { kind: "ready" };}
      instruments = new Map(plan.choices.map(({ ordinal, instrument }) => [ordinal, instrument]));
      const { parsed } = await renderForUpload(archive.bytes, archive.name, plan.profile, plan.choices, {
        signal,
        metadata,
        legacyPartPages: source.partPages,
        conversion: { origin: mode, original: revision, untouched: plan.untouched, unmatched: plan.unmatched, legacyTrumpets: plan.legacyTrumpets },
        openSession: { session, catalog, renderer: library.renderer, useProfile: (next) => { profile = next; } },
      });
      return { kind: "rendered", parsed };
    } finally {
      await session.dispose();
    }
  } finally {
    await library.dispose();
  }
}
