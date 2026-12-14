import z from "zod";
import { zFormattingProfile } from "./formattingProfile";
import { zInstrument } from "./instrument";

/**
 * The sidecar written next to an exported score. It is the only channel between
 * the export app and the uploader: the web app has no MuseScore process and no
 * .mscx at upload time, so anything the filenames cannot carry must live here.
 */
export const METAJSON_VERSION = 2;

export const zMetajsonPart = z.object({
  /** Arbitrary, as authored in MuseScore. Never derived from a filename. */
  name: z.string(),
  instrument: zInstrument,
  /** Page files in reading order. Order is meaning; names are not parsed. */
  svg: z.array(z.string()),
  midi: z.string(),
});
export type MetajsonPart = z.infer<typeof zMetajsonPart>;

/** The score and version a .mscz was uploaded as. */
export const zScoreIdentity = z.object({
  scoreId: z.string(),
  revisionId: z.string(),
});
export type ScoreIdentity = z.infer<typeof zScoreIdentity>;

export const zMetajson = z.object({
  version: z.literal(METAJSON_VERSION),
  /** The identity found in the exported .mscz, when it carries one. */
  source: zScoreIdentity.optional(),
  composer: z.string(),
  /** MuseScore's "arranger" property. Absent from sidecars written before it. */
  arranger: z.string().optional(),
  previousSource: z.string(),
  poet: z.string(),
  parts: z.array(zMetajsonPart),
  /** Browser uploads: the formatting profile the pages were rendered with. */
  formatting: zFormattingProfile.optional(),
  /** Browser uploads: what rendered the pages, so a re-render can be checked or reproduced. */
  renderer: z
    .object({
      library: z.string(),
      engine: z.string(),
      renderer: z.string(),
      manifestSha256: z.string(),
      fonts: z.array(z.object({ path: z.string(), sha256: z.string() })),
    })
    .optional(),
});
export type Metajson = z.infer<typeof zMetajson>;

/**
 * Pre-v2 sidecars carry only the metadata fields, leaving part names and
 * instruments to be guessed from filenames. Accepted on read so old exported
 * folders still upload; see scripts/maintenance/backfillMetajson.ts.
 */
export const zLegacyMetajson = z.object({
  version: z.undefined(),
  composer: z.string().optional(),
  previousSource: z.string().optional(),
  poet: z.string().optional(),
});
export type LegacyMetajson = z.infer<typeof zLegacyMetajson>;

export const isMetajsonV2 = (value: unknown): value is Metajson =>
  zMetajson.safeParse(value).success;
