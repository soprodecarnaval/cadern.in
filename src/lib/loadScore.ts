import {
  getMemberRole,
  getScore,
  getScoreRevision,
  getProject,
} from "./db";
import { FEATURE_FLAG_COLLAB_FLOW } from "../featureFlags";
import { isReviewer } from "./roles";
import { resolveScoreMetadata, uploadedScoreMetadata } from "./scoreMetadata";
import type { ScoreData, ScoreMetadata } from "../../types/docs";
import type { ScoreDisplayArrangement, ScoreDisplayPart } from "../tsx/components/scores/detail/ScoreDisplay";

export interface LoadedScore extends ScoreMetadata {
  scoreId: string;
  revisionId: string;
  latestRevisionId: string;
  publishedRevisionId: string | null;
  /** The version the owner published directly, without a songbook. */
  directPublishRevisionId: string | null;
  /** Whether a published songbook also publishes it, at whichever version. */
  publishedInSongbooks: boolean;
  forkedFrom: ScoreData["forkedFrom"];
  revisionNumber: number;
  uploaded: ScoreMetadata;
  projectId: string;
  projectTitle: string;
  msczUrl: string;
  /** Full-score MusicXML with the corrected instruments (025); revisions sent before have none. */
  musicXmlUrl: string | null;
  arrangementMidiUrl: string | null;
  arrangement?: ScoreDisplayArrangement;
  parts: ScoreDisplayPart[];
}

export async function loadScore(
  scoreId: string,
  revisionId: string | undefined,
  uid: string | undefined,
): Promise<LoadedScore> {
  const song = await getScore(scoreId);
  if (!song || song.deletedAt) {
    throw new Error("Partitura não encontrada");
  }

  // Without a version in the URL, members get the latest and everyone else
  // the published one, when there is one (collab-flow §4.4).
  const isMember =
    !!uid && isReviewer(await getMemberRole(song.projectId, uid));
  const publishedId =
    FEATURE_FLAG_COLLAB_FLOW && !isMember
      ? song.published?.revisionId
      : undefined;
  const resolvedRevisionId = revisionId ?? publishedId ?? song.latestRevisionId;
  const [rev, project] = await Promise.all([
    getScoreRevision(scoreId, resolvedRevisionId),
    getProject(song.projectId),
  ]);
  if (!rev) {
    throw new Error("Versão não encontrada");
  }
  // A deleted project hides its scores (collab-flow §6).
  if (project?.deletedAt) {
    throw new Error("Partitura não encontrada");
  }
  const projectTitle = project?.title ?? song.projectId;

  return {
    scoreId,
    revisionId: resolvedRevisionId,
    latestRevisionId: song.latestRevisionId,
    publishedRevisionId: song.published?.revisionId ?? null,
    directPublishRevisionId: song.directPublish?.revisionId ?? null,
    publishedInSongbooks: (song.published?.songbookIds.length ?? 0) > 0,
    forkedFrom: song.forkedFrom,
    revisionNumber: rev.revisionNumber,
    ...resolveScoreMetadata(song),
    uploaded: uploadedScoreMetadata(song),
    projectId: song.projectId,
    projectTitle,
    msczUrl: rev.mscz.url,
    musicXmlUrl: rev.musicxml?.url || null,
    arrangementMidiUrl: rev.midi.url || null,
    arrangement: rev.arrangement && {
      svgUrls: rev.arrangement.svg.map(({ url }) => url),
      playback: rev.arrangement.playback && { midiUrl: rev.arrangement.playback.midi.url, timingUrl: rev.arrangement.playback.timing.url },
    },
    parts: rev.parts.map((part) => ({
      name: part.name,
      instrument: part.instrument,
      svgUrls: part.svg.map((f) => f.url),
      midiUrl: part.midi.url || null,
      playback: part.playback && {
        midiUrl: part.playback.midi.url,
        timingUrl: part.playback.timing.url,
      },
    })),
  };
}
