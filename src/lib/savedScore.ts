import type { ScoreMetadata } from "../../types/docs";
import type { UploadContext } from "../../types/exportDeepLink";
import type { ScoreIdentity } from "../../types/metajson";
import { resolveScoreMetadata } from "./scoreMetadata";
import { resolveUploadTarget, type UploadTargetLookups } from "./uploadTarget";

/** The score in cadern.in that a file is a new version, or a copy, of. */
export type SavedScore = {
  kind: "version" | "fork";
  /** Sent as the file's identity, so retitling the score cannot change where it goes. */
  source: ScoreIdentity;
  /** Its current metadata, admin corrections included. */
  metadata: ScoreMetadata;
  /** Fields an admin corrected: the correction outranks what a new version says. */
  corrected: (keyof ScoreMetadata)[];
  /** The original's project, for a copy. */
  projectTitle?: string;
};

/**
 * Finds the score a file goes to: the one the file identifies, else the one the
 * send was launched from, else the one with the file's title. Null for a new score.
 * Only reads scores, which are public: `prepareUpload` still checks permissions.
 */
export async function findSavedScore(
  context: UploadContext,
  file: { title: string; source: ScoreIdentity | null },
  getScore: UploadTargetLookups["getScore"],
  lookups?: UploadTargetLookups,
): Promise<SavedScore | null> {
  let source = file.source;
  if (!source && context.scoreId) {
    const launched = await getScore(context.scoreId);
    source = launched && { scoreId: launched.id, revisionId: launched.latestRevisionId };
  }
  const target = await resolveUploadTarget({ title: file.title, ...(source ? { source } : {}) }, context.projectId, lookups);
  if (target.kind === "new") {return null;}
  const score = await getScore(target.kind === "fork" ? target.source.scoreId : target.scoreId);
  if (!score) {return null;}
  const metadata = resolveScoreMetadata(score);
  if (target.kind === "fork") {
    const { scoreId, revisionId } = target.source;
    return { kind: "fork", source: { scoreId, revisionId }, metadata, corrected: [], projectTitle: target.sourceProjectTitle };
  }
  const override = score.metadataOverride ?? {};
  return {
    kind: "version",
    source: { scoreId: score.id, revisionId: score.latestRevisionId },
    metadata,
    corrected: (Object.keys(override) as (keyof ScoreMetadata)[]).filter((field) => override[field] !== undefined),
  };
}
