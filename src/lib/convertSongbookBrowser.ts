import type { User } from "firebase/auth";
import * as db from "./db";
import { convertSongbook, isConversionOf, type ConversionServices } from "./convertSongbook";
import { stampMsczIdentityBytes } from "./msczIdentity";
import { loadScoreLibrary } from "./scoreEngine";
import { libraryPool, type LibraryPool } from "./scoreRender/libraryPool";
import { reformatPositions } from "./scoreRender/reformatPositions";
import { StageTimings } from "./stageTimings";
import { resolveScoreMetadata } from "./scoreMetadata";
import { resolveUploadTarget } from "./uploadTarget";
import { uploadScore } from "./uploadScore";

const metadataFor = ({ source, score }: Parameters<ConversionServices["check"]>[0]) =>
  resolveScoreMetadata(source.metadata ? { ...score, cachedMetadata: source.metadata } : score);

export async function convertSongbookInBrowser(
  snapshot: Parameters<typeof convertSongbook>[0],
  user: User,
  options: Parameters<typeof convertSongbook>[3],
) {
  // One engine for the whole run; the stage times are logged at the end, finished or not.
  const libraries = libraryPool(loadScoreLibrary);
  const timings = new StageTimings();
  try {
    return await convertSongbook(snapshot, user, services(libraries, timings), options);
  } finally {
    await libraries.dispose();
    console.info("Conversão do caderninho: tempo por etapa");
    console.table(timings.summary());
  }
}

function services(libraries: LibraryPool, timings: StageTimings): ConversionServices {
  return {
    ...db,
    check: async (candidate, signal) =>
      (await timings.time("check", () =>
        reformatPositions(candidate.source, metadataFor(candidate), "check", { signal, libraries, timings }))).kind === "ready",
    async save(candidate, projectId, uploader, signal) {
      const source = { scoreId: candidate.score.id, revisionId: candidate.source.id };
      const metadata = metadataFor(candidate);
      const target = await resolveUploadTarget({ title: metadata.title, source }, projectId);
      if (target.kind === "new" || (target.kind === "fork" && target.source.revisionId !== source.revisionId)) {
        throw new Error(`O destino de “${metadata.title}” mudou. Tente novamente.`);
      }
      if (candidate.currentId !== source.scoreId && target.scoreId !== candidate.currentId) {
        throw new Error(`A derivação de “${metadata.title}” mudou. Tente novamente.`);
      }
      if (target.kind === "version") {
        const latestId = (await db.getScore(target.scoreId))?.latestRevisionId;
        const latest = latestId ? await db.getScoreRevision(target.scoreId, latestId) : null;
        if (latest && isConversionOf(latest, candidate, uploader.uid)) {return { scoreId: target.scoreId, revisionId: latest.id };}
      }
      const result = await reformatPositions(candidate.source, metadata, candidate.origin, { signal, libraries, timings });
      if (result.kind !== "rendered") {throw new Error(`Não foi possível reformatar “${metadata.title}”.`);}
      signal?.throwIfAborted();
      return timings.time("upload", () => uploadScore(result.parsed, projectId, target, uploader, {
        kind: "reformat",
        positionConversion: { ...candidate.origin, sourceRevisionId: candidate.source.id },
        stampMscz: async (file, identity) => new File(
          [stampMsczIdentityBytes(new Uint8Array(await file.arrayBuffer()), identity)], file.name, { type: file.type },
        ),
      }));
    },
  };
}
