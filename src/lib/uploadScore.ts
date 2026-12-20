import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import { storage } from "../firebase";
import { scoreRevisionStoragePath } from "./storagePaths";
import type { ParsedPlayback, ParsedScore } from "./parseUploadedFiles";
import type { User } from "firebase/auth";
import { commitScoreRevision, createScore, softDeleteScore } from "./db";
import { newRevisionId, revisionSlug } from "./revisionId";
import type { UploadTarget } from "./uploadTarget";
import type { ScoreIdentity } from "../../types/metajson";
import type { PositionConversion } from "../../types/docs";

export interface UploadProgress {
  stage: "preparing" | "uploading" | "writing-firestore" | "done";
  filesUploaded: number;
  filesTotal: number;
}

export type OnProgress = (progress: UploadProgress) => void;

/** Files sent at once: each upload waits on round trips more than on bandwidth. */
const UPLOAD_CONCURRENCY = 6;

/** Run `task` over `items`, at most `limit` at a time; the first failure stops new starts and is thrown. */
export async function eachWithLimit<T>(items: readonly T[], limit: number, task: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  let failed = false;
  const worker = async () => {
    while (!failed && next < items.length) {
      const item = items[next++];
      try {
        await task(item);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

export async function uploadScore(
  parsed: ParsedScore,
  projectId: string,
  target: UploadTarget,
  user: User,
  options: {
    onProgress?: OnProgress;
    // Writes the score and version this upload creates into the .mscz.
    stampMscz?: (file: File, identity: ScoreIdentity) => Promise<File>;
    // "reformat": the same .mscz formatted again (ticket 013).
    kind?: "upload" | "reformat";
    positionConversion?: PositionConversion;
  } = {},
): Promise<ScoreIdentity> {
  const { onProgress, stampMscz, kind, positionConversion } = options;
  const scoreId = target.scoreId;
  const metadata = {
    title: parsed.title,
    composer: parsed.composer,
    // Only when there is one: scores without it keep the field absent.
    ...(parsed.arranger ? { arranger: parsed.arranger } : {}),
    sub: parsed.sub,
    tags: parsed.tags,
  };
  // The revision's place in the chain (number, predecessor) is settled by the
  // transaction in commitScoreRevision; the id only has to be unique.
  const slug = revisionSlug(parsed.title, new Date());
  const revId = newRevisionId(slug);
  const storageBase = scoreRevisionStoragePath(projectId, scoreId, revId);

  // Create the container first: Firestore rules need it when committing the
  // revision, and failed uploads can soft-delete the unfinished container.
  const filesTotal = parsed.fileMap.size;
  const isNewScore = target.kind !== "version";
  if (isNewScore) {
    await createScore(scoreId, {
      projectId,
      uploadedBy: user.uid,
      metadata,
      forkedFrom: target.kind === "fork" ? target.source : undefined,
    });
  }

  try {
    let filesUploaded = 0;

    onProgress?.({ stage: "uploading", filesUploaded: 0, filesTotal });

    const storageFiles = new Map<string, { path: string; url: string }>();

    const uploadOne = async ([key, original]: [string, File]) => {
      const file =
        key === "mscz" && stampMscz
          ? await stampMscz(original, { scoreId, revisionId: revId })
          : original;
      let storagePath: string;
      if (key === "mscz") {
        storagePath = `${storageBase}/score.mscz`;
      } else if (key === "metajson") {
        storagePath = `${storageBase}/score.metajson`;
      } else if (key === "midi") {
        storagePath = `${storageBase}/score.midi`;
      } else if (key === "musicxml") {
        storagePath = `${storageBase}/score.musicxml`;
      } else {
        storagePath = `${storageBase}/${key}`;
      }

      const storageRef = ref(storage, storagePath);
      const buffer = await file.arrayBuffer();
      await uploadBytes(storageRef, buffer, {
        contentType: file.type || "application/octet-stream",
      });
      const url = await getDownloadURL(storageRef);
      storageFiles.set(key, { path: storagePath, url });

      filesUploaded++;
      onProgress?.({ stage: "uploading", filesUploaded, filesTotal });
    };
    await eachWithLimit([...parsed.fileMap], UPLOAD_CONCURRENCY, uploadOne);
    for (const [key, file] of parsed.linked ?? []) {storageFiles.set(key, file);}

    onProgress?.({
      stage: "writing-firestore",
      filesUploaded: filesTotal,
      filesTotal,
    });

    const missing = (key: string) => ({ path: key, url: "" });

    const playbackFiles = (playback: ParsedPlayback) => ({
      midi: storageFiles.get(playback.midi) ?? missing(playback.midi),
      timing: storageFiles.get(playback.timing) ?? missing(playback.timing),
    });

    const revisionParts = parsed.parts.map((part) => ({
      // `name` is the authored part name and may contain anything, including a
      // path separator — keys are built from `basename`, never from it.
      name: part.name,
      instrument: part.instrument,
      svg: part.svg.map(
        (svgKey) => storageFiles.get(svgKey) ?? missing(svgKey),
      ),
      midi: storageFiles.get(part.midi) ?? missing(part.midi),
      ...(part.playback ? { playback: playbackFiles(part.playback) } : {}),
      ...(part.legacyTrumpet ? { legacyTrumpet: part.legacyTrumpet } : {}),
    }));

    await commitScoreRevision(scoreId, revId, {
      uploadedBy: user.uid,
      slug,
      metadata,
      origin:
        target.kind === "fork"
          ? {
              type: "fork",
              sourceScoreId: target.source.scoreId,
              sourceRevisionId: target.source.revisionId,
              sourceProjectId: target.source.projectId,
            }
          : { type: "upload" },
      mscz: storageFiles.get("mscz") ?? missing("mscz"),
      metajson: storageFiles.get("metajson") ?? missing("metajson"),
      midi: storageFiles.get("midi") ?? missing("midi"),
      ...(storageFiles.has("musicxml") ? { musicxml: storageFiles.get("musicxml")! } : {}),
      parts: revisionParts,
      ...(parsed.arrangement ? {
        arrangement: {
          svg: parsed.arrangement.svg.map((key) => storageFiles.get(key) ?? missing(key)),
          ...(parsed.arrangement.playback ? { playback: playbackFiles(parsed.arrangement.playback) } : {}),
        },
      } : {}),
      notes: "",
      ...(kind === "reformat" ? { kind } : {}),
      ...(positionConversion ? { positionConversion } : {}),
    });
  } catch (error) {
    // A score created above but never given a revision would list without
    // opening. Soft, not hard: firestore.rules lets its creator soft-delete a
    // score that has no revision yet, and nobody hard-delete one.
    if (isNewScore) {
      await softDeleteScore(scoreId).catch(() => undefined);
    }
    throw error;
  }

  onProgress?.({ stage: "done", filesUploaded: filesTotal, filesTotal });
  return { scoreId, revisionId: revId };
}
