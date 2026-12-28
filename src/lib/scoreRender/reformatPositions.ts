import type { FingeringOrigin, PartData, ScoreMetadata, ScoreRevisionDoc } from "../../../types/docs";
import type { Instrument } from "../../../types/instrument";
import { detectNotations } from "../fingeringNotation";
import { chosenFamily } from "../instruments";
import { loadScoreLibrary } from "../scoreEngine";
import { caderninhoPartTransform } from "./partTransform";
import { positionConversionParts } from "./positionConversion";
import { libraryOptionsFor, resolvePartFormatting, sheetLayoutFor } from "./profile";
import { profileWithSmartFormatting } from "../smartFormatting";
import type { RunSmartFormatting } from "../smartFormatting/types";
import type { FormattingProfile } from "../../../types/formattingProfile";
import { samePartMusic } from "./sameMusic";
import { downloadReformatSource, openScoreParts, type DownloadedSource } from "./reformatSource";
import { profileWithChoices, renderForUpload } from "./renderForUpload";
import type { ParsedScore } from "../parseUploadedFiles";
import type { StageTimings } from "../stageTimings";
import type { LibraryPool } from "./libraryPool";
import type { SourceCache } from "./sourceCache";

export type ReformatJob = {
  signal?: AbortSignal;
  /** Libraries shared across the job's scores, one checked out per call; without one, each call starts and disposes its own. */
  libraries?: LibraryPool;
  timings?: StageTimings;
  /** Downloads shared across the job's passes; without one, each call downloads again. */
  sources?: SourceCache<ScoreRevisionDoc, DownloadedSource>;
  /** Old valve part pages fetched ahead of the render; without them, the render fetches each one. */
  legacyPages?: SourceCache<ScoreRevisionDoc, ReadonlyMap<string, string | null>>;
  /**
   * The automatic adjustment (smart formatting) the send screen runs on import: sizes the converted
   * parts and moves their page-1 markings off the new fingerings. Without it, they are drawn with
   * the stored sizes and no moves.
   */
  smartFormatting?: RunSmartFormatting;
};

/** Versions saved before parts recorded their notation (029) get it from their formatting or file. */
async function withNotations(parts: readonly PartData[], source: DownloadedSource): Promise<readonly PartData[]> {
  if (parts.every(({ instrument, fingeringNotation }) => fingeringNotation || !chosenFamily(instrument))) {return parts;}
  const notations = await detectNotations(parts, {
    formatting: source.formatting, map: source.musicXml?.map, readArchive: () => Promise.resolve(source.archive),
  });
  return parts.map((part, index) => {
    const fingeringNotation = part.fingeringNotation ?? notations[index];
    return fingeringNotation ? { ...part, fingeringNotation } : part;
  });
}

/** Compares catalog parts' notes, by ordinal, when the score has a trumpet in each pirata; the others don't need the export. */
async function trumpetTwins(
  parts: readonly PartData[],
  { session, catalog }: Pick<Awaited<ReturnType<typeof openScoreParts>>, "session" | "catalog">,
  signal?: AbortSignal,
): Promise<((ordinal: number, other: number) => boolean) | undefined> {
  const has = (notation: PartData["fingeringNotation"]) => parts.some(({ instrument, fingeringNotation }) =>
    chosenFamily(instrument) === "trumpet" && fingeringNotation === notation);
  if (!has("valves") || !has("positions")) {return undefined;}
  const same = samePartMusic(await session.exportMusicXml({ expectedRevision: catalog.revision, signal }));
  const idOf = (ordinal: number) => catalog.parts.find((part) => part.ordinal === ordinal)?.id ?? "";
  return (ordinal, other) => same(idOf(ordinal), idOf(other));
}

/** Validate one score without uploads; a second pass builds one bundle at a time. */
export async function reformatPositions(
  revision: ScoreRevisionDoc,
  metadata: ScoreMetadata,
  mode: "check" | FingeringOrigin,
  { signal, libraries, timings, sources, legacyPages, smartFormatting }: ReformatJob = {},
): Promise<{ kind: "unchanged" | "ready" } | { kind: "rendered"; parsed: ParsedScore }> {
  if (!revision.parts.some(({ instrument }) => chosenFamily(instrument))) {return { kind: "unchanged" };}
  const time = <T>(stage: string, run: () => Promise<T>) => timings ? timings.time(stage, run) : run();
  const source = await time("download", () => sources ? sources.load(revision) : downloadReformatSource(revision, { signal }));
  const archive = { name: `${metadata.title}.mscz`, bytes: source.archive };
  let profile = source.profile;
  let instruments = new Map<number, Instrument>();
  const options = { ...libraryOptionsFor(profile), partPlayback: true };
  const library = await time("engine", () => libraries ? libraries.get(options) : loadScoreLibrary({ ...options, signal }));
  let failed = false;
  try {
    const opened = await time("open", () => openScoreParts(library, archive, source.musicXml, {
      signal,
      compatibility: "allowUnverified",
      partTransform: (input) => caderninhoPartTransform(profile, undefined, (part) => instruments.get(part.ordinal))(input),
      partLayout: (part) => sheetLayoutFor(resolvePartFormatting(profile, part)),
    }));
    const { session, catalog } = opened;
    // The engine draws with `profile`: a part whose settings change is drawn again.
    const useProfile = (next: FormattingProfile) => {
      for (const part of catalog.parts) {
        if (JSON.stringify(resolvePartFormatting(next, part)) !== JSON.stringify(resolvePartFormatting(profile, part))) {
          session.invalidate({ kind: "part", partId: part.id });
        }
      }
      profile = next;
    };
    try {
      const parts = await withNotations(revision.parts, source);
      const plan = positionConversionParts(parts, catalog.parts, profile, await trumpetTwins(parts, opened, signal));
      // An old page joined to a trumpet already on positions changes the score without redrawing any part.
      if (plan.choices.length === plan.untouched.size && !plan.legacyTrumpets.size) {return { kind: "unchanged" };}
      if (mode === "check") {return { kind: "ready" };}
      instruments = new Map(plan.choices.map(({ ordinal, instrument }) => [ordinal, instrument]));
      const pages = legacyPages && await time("legacy pages", () => legacyPages.load(revision));
      const targets = catalog.parts.flatMap((part) => {
        const choice = plan.choices.find(({ ordinal }) => ordinal === part.ordinal);
        return choice && plan.converted.has(part.ordinal) ? [{ part, instrument: choice.instrument }] : [];
      });
      const adjusted = smartFormatting && targets.length
        ? await time("smart formatting", async () => {
          const drawing = profileWithChoices(plan.profile, catalog.parts, plan.choices);
          useProfile(drawing);
          const result = await smartFormatting(session, targets, drawing, { signal: signal ?? new AbortController().signal, useProfile });
          return profileWithSmartFormatting(plan.profile, result, catalog.parts);
        })
        : plan.profile;
      const { parsed } = await time("render", () => renderForUpload(archive.bytes, archive.name, adjusted, plan.choices, {
        signal,
        metadata,
        legacyPartPages: source.partPages,
        ...(pages ? { legacyPages: pages } : {}),
        conversion: { origin: mode, original: revision, untouched: plan.untouched, unmatched: plan.unmatched, legacyTrumpets: plan.legacyTrumpets, converted: plan.converted },
        openSession: { session, catalog, renderer: library.renderer, useProfile },
      }));
      return { kind: "rendered", parsed };
    } finally {
      await session.dispose();
    }
  } catch (error) {
    failed = true;
    throw error;
  } finally {
    if (!libraries) {await library.dispose();} else if (failed) {await libraries.discard(library);} else {await libraries.release(library);}
  }
}
