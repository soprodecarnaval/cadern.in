import type { User } from "firebase/auth";
import * as db from "./db";
import { convertSongbook, isConversionOf, type ConversionServices } from "./convertSongbook";
import { stampMsczIdentityBytes } from "./msczIdentity";
import { reformatPositions } from "./scoreRender/reformatPositions";
import { resolveScoreMetadata } from "./scoreMetadata";
import { resolveUploadTarget } from "./uploadTarget";
import { uploadScore } from "./uploadScore";

const metadataFor = ({ source, score }: Parameters<ConversionServices["check"]>[0]) =>
  resolveScoreMetadata(source.metadata ? { ...score, cachedMetadata: source.metadata } : score);

export function convertSongbookInBrowser(
  snapshot: Parameters<typeof convertSongbook>[0],
  user: User,
  options: Parameters<typeof convertSongbook>[3],
) {
  return convertSongbook(snapshot, user, {
    ...db,
    check: async (candidate, signal) =>
      (await reformatPositions(candidate.source, metadataFor(candidate), "check", signal)).kind === "ready",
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
      const result = await reformatPositions(candidate.source, metadata, candidate.origin, signal);
      if (result.kind !== "rendered") {throw new Error(`Não foi possível reformatar “${metadata.title}”.`);}
      signal?.throwIfAborted();
      return uploadScore(result.parsed, projectId, target, uploader, {
        kind: "reformat",
        positionConversion: { ...candidate.origin, sourceRevisionId: candidate.source.id },
        stampMscz: async (file, identity) => new File(
          [stampMsczIdentityBytes(new Uint8Array(await file.arrayBuffer()), identity)], file.name, { type: file.type },
        ),
      });
    },
  }, options);
}
