import type { User } from "firebase/auth";
import type { ScoreRevisionDoc } from "../../types/docs";
import type { ScoreIdentity } from "../../types/metajson";
import * as db from "./db";
import { convertSongbook, ENGINES, isConversionOf, type Candidate, type ConversionServices } from "./convertSongbook";
import { stampMsczIdentityBytes } from "./msczIdentity";
import type { ParsedScore } from "./parseUploadedFiles";
import { loadScoreLibrary } from "./scoreEngine";
import { libraryPool, type LibraryPool } from "./scoreRender/libraryPool";
import { reformatPositions } from "./scoreRender/reformatPositions";
import { downloadReformatSource, fetchLegacyPages, type DownloadedSource } from "./scoreRender/reformatSource";
import { sourceCache, type SourceCache } from "./scoreRender/sourceCache";
import { runSmartFormatting } from "./smartFormatting";
import { StageTimings } from "./stageTimings";
import { resolveScoreMetadata } from "./scoreMetadata";
import { resolveUploadTarget, type UploadTarget } from "./uploadTarget";
import { uploadScore } from "./uploadScore";

type Prepared =
  | { kind: "reused"; identity: ScoreIdentity }
  | { kind: "rendered"; candidate: Candidate; parsed: ParsedScore; target: UploadTarget };

type TargetLookup = { target: UploadTarget; latest: db.WithId<ScoreRevisionDoc> | null };

type Job = {
  libraries: LibraryPool;
  timings: StageTimings;
  sources: SourceCache<ScoreRevisionDoc, DownloadedSource>;
  /** Fetched one score ahead in the convert pass only, so the check pass doesn't hold them all. */
  legacyPages: SourceCache<ScoreRevisionDoc, ReadonlyMap<string, string | null>>;
  /** Upload targets looked up one score ahead, so Firestore round trips don't hold up the engine. */
  targets: Map<Candidate, Promise<TargetLookup>>;
};

const metadataFor = ({ source, score }: Candidate) =>
  resolveScoreMetadata(source.metadata ? { ...score, cachedMetadata: source.metadata } : score);

export async function convertSongbookInBrowser(
  snapshot: Parameters<typeof convertSongbook>[0],
  user: User,
  options: Omit<NonNullable<Parameters<typeof convertSongbook>[3]>, "timings"> = {},
) {
  // One engine and one download per score for the whole run; the stage times are logged at the end, finished or not.
  const timings = new StageTimings();
  const job: Job = {
    libraries: libraryPool(loadScoreLibrary, { capacity: ENGINES }),
    timings,
    sources: sourceCache((revision) => downloadReformatSource(revision, { signal: options.signal })),
    legacyPages: sourceCache((revision) => fetchLegacyPages(revision, { signal: options.signal })),
    targets: new Map(),
  };
  try {
    return await convertSongbook(snapshot, user, services(job), { ...options, timings });
  } finally {
    await job.libraries.dispose();
    console.info("Conversão do caderninho: tempo por etapa. As etapas se sobrepõem, então a soma passa do total.");
    console.table(timings.summary());
  }
}

function services({ libraries, timings, sources, legacyPages, targets }: Job): ConversionServices<Prepared> {
  /** The score or fork the conversion uploads to, and that score's latest version when it is the same score. */
  const targetFor = (candidate: Candidate, projectId: string): Promise<TargetLookup> => {
    const known = targets.get(candidate);
    if (known) {return known;}
    const lookup = timings.time("target", async () => {
      const source = { scoreId: candidate.score.id, revisionId: candidate.source.id };
      const target = await resolveUploadTarget({ title: metadataFor(candidate).title, source }, projectId);
      const latestId = target.kind === "version" ? (await db.getScore(target.scoreId))?.latestRevisionId : undefined;
      return { target, latest: latestId ? await db.getScoreRevision(target.scoreId, latestId) : null };
    });
    targets.set(candidate, lookup);
    // A lookahead nobody awaited yet must not report an unhandled rejection; prepare sees the error.
    lookup.catch(() => undefined);
    return lookup;
  };
  return {
    ...db,
    prefetch: (candidate, pass, projectId) => {
      if (pass === "check") {
        void sources.load(candidate.source);
        return;
      }
      void legacyPages.load(candidate.source);
      void targetFor(candidate, projectId);
    },
    async check(candidate, signal) {
      try {
        const result = await timings.time("check", () =>
          reformatPositions(candidate.source, metadataFor(candidate), "check", { signal, libraries, timings, sources }));
        if (result.kind !== "ready") {sources.drop(candidate.source);}
        return result.kind === "ready";
      } catch (error) {
        sources.drop(candidate.source);
        throw error;
      }
    },
    async prepare(candidate, projectId, uploader, signal) {
      const source = { scoreId: candidate.score.id, revisionId: candidate.source.id };
      const metadata = metadataFor(candidate);
      const lookup = targetFor(candidate, projectId);
      targets.delete(candidate);
      const { target, latest } = await timings.time("waiting for target", () => lookup);
      if (target.kind === "new" || (target.kind === "fork" && target.source.revisionId !== source.revisionId)) {
        throw new Error(`O destino de “${metadata.title}” mudou. Tente novamente.`);
      }
      if (candidate.currentId !== source.scoreId && target.scoreId !== candidate.currentId) {
        throw new Error(`A derivação de “${metadata.title}” mudou. Tente novamente.`);
      }
      try {
        if (target.kind === "version" && latest && isConversionOf(latest, candidate, uploader.uid)) {
          return { kind: "reused", identity: { scoreId: target.scoreId, revisionId: latest.id } };
        }
        // Converted parts get the send screen's automatic adjustment: the new fingerings sit where
        // the old layout had none, so the markings are moved off them (issue #538).
        const result = await reformatPositions(candidate.source, metadata, candidate.origin, {
          signal, libraries, timings, sources, legacyPages, smartFormatting: runSmartFormatting,
        });
        if (result.kind !== "rendered") {throw new Error(`Não foi possível reformatar “${metadata.title}”.`);}
        return { kind: "rendered", candidate, parsed: result.parsed, target };
      } finally {
        sources.drop(candidate.source);
        legacyPages.drop(candidate.source);
      }
    },
    async store(prepared, projectId, uploader, signal) {
      if (prepared.kind === "reused") {return prepared.identity;}
      signal?.throwIfAborted();
      const { candidate, parsed, target } = prepared;
      const started = timings.clock();
      let filesSent: { at: number; count: number } | undefined;
      const identity = await uploadScore(parsed, projectId, target, uploader, {
        kind: "reformat",
        compressText: true,
        positionConversion: { ...candidate.origin, sourceRevisionId: candidate.source.id },
        stampMscz: async (file, scoreIdentity) => new File(
          [stampMsczIdentityBytes(new Uint8Array(await file.arrayBuffer()), scoreIdentity)], file.name, { type: file.type },
        ),
        onProgress: ({ stage, filesTotal }) => {
          if (stage === "writing-firestore") {filesSent = { at: timings.clock(), count: filesTotal };}
        },
      });
      if (filesSent) {
        timings.add("upload files", filesSent.at - started);
        timings.add("files sent", 0, filesSent.count);
        timings.add("save version", timings.clock() - filesSent.at);
      }
      return identity;
    },
  };
}
