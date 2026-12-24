import type { PartData, ScoreDoc, ScoreRevisionDoc } from "../../types/docs";
import type {
  ScoreRevisionViewModel,
  ScoreViewModel,
} from "../../types/viewModels";
import type { WithId } from "./db";
import { resolveScoreMetadata, type ScoreMetadataSource } from "./scoreMetadata";

const partFiles = ({ svg, midi, playback }: Pick<PartData, "svg" | "midi" | "playback">) => ({
  svg: svg.map(({ url }) => url),
  midi: midi.url,
  ...(playback ? { playback: { midi: playback.midi.url, timing: playback.timing.url } } : {}),
});

export function toScoreRevisionViewModel(
  revision: WithId<ScoreRevisionDoc>,
): ScoreRevisionViewModel {
  return {
    id: revision.id,
    revisionNumber: revision.revisionNumber,
    uploadedBy: revision.uploadedBy,
    uploadedAt: revision.uploadedAt,
    mscz: revision.mscz.url,
    metajson: revision.metajson.url,
    midi: revision.midi.url,
    parts: revision.parts.map(({ name, instrument, fingeringNotation, legacyTrumpet, ...files }) => ({
      name,
      instrument,
      ...partFiles(files),
      ...(fingeringNotation ? { fingeringNotation } : {}),
      ...(legacyTrumpet ? { legacyTrumpet: { ...partFiles(legacyTrumpet), origin: legacyTrumpet.origin } } : {}),
    })),
    ...(revision.arrangement ? { arrangementSvg: revision.arrangement.svg.map(({ url }) => url) } : {}),
    notes: revision.notes,
    ...(revision.positionConversion ? { positionConversion: true } : {}),
  };
}

/** `revision` becomes the view model's `latestRevision`: the one it shows. */
export function toScoreViewModel(
  score: ScoreMetadataSource & Pick<WithId<ScoreDoc>, "id" | "projectId">,
  revision: WithId<ScoreRevisionDoc>,
  projectTitle: string,
): ScoreViewModel {
  return {
    id: score.id,
    ...resolveScoreMetadata(score),
    projectId: score.projectId,
    projectTitle,
    latestRevision: toScoreRevisionViewModel(revision),
  };
}
