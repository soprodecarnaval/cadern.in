import { useEffect, useState } from "react";
import type { ScoreRevisionDoc } from "../../../../../types/docs";
import type { WithId } from "../../../../lib/db";
import { getScoreRevision } from "../../../../lib/songbook";
import type { NumberedSongbookScoreViewModel } from "../../../../../types/viewModels";
import {
  type NewVersionRevision,
  type NewVersionRows,
  SongbookNewVersionsModalView,
} from "./SongbookNewVersionsModalView";

export type SongbookNewVersionsModalServices = Pick<
  typeof import("../../../../lib/db"),
  "getProjectMembers" | "getScoreRevision"
>;

type Timestamp = ScoreRevisionDoc["uploadedAt"] | undefined;

// Fixtures may carry plain objects for timestamps: no date then.
const toDate = (at: Timestamp): Date | null =>
  typeof at?.toDate === "function" ? at.toDate() : null;

const latestKey = (item: NumberedSongbookScoreViewModel) =>
  `${item.score.id}/${item.latestRevisionId ?? ""}`;

/**
 * The new-versions modal for a songbook's stale scores. Loads each one's
 * latest version and the project's member names only while open, and keeps
 * what it loaded, so a save's reload of the page doesn't show a spinner.
 */
export function SongbookNewVersionsModal({
  services,
  projectId,
  stale,
  show,
  focusScoreId,
  onSave,
  onClose,
}: {
  services: SongbookNewVersionsModalServices;
  // The songbook's project: its members name the uploaders.
  projectId: string;
  stale: NumberedSongbookScoreViewModel[];
  show: boolean;
  focusScoreId: string | null;
  onSave: (scoreIds: string[], note: string) => Promise<number>;
  onClose: () => void;
}) {
  const [latest, setLatest] = useState<ReadonlyMap<string, WithId<ScoreRevisionDoc>>>(new Map());
  const [names, setNames] = useState<ReadonlyMap<string, string> | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const missing = stale.filter((item) => !latest.has(latestKey(item)));
  const missingKeys = missing.map(latestKey).join(",");

  useEffect(() => {
    if (!show || (missing.length === 0 && names)) {
      return;
    }
    let cancelled = false;
    setFailed(false);
    void Promise.all([
      Promise.all(
        missing.map(async (item) => {
          const revision = await services.getScoreRevision(
            item.score.id,
            item.latestRevisionId!,
          );
          if (!revision) {
            throw new Error("Score revision not found");
          }
          return [latestKey(item), revision] as const;
        }),
      ),
      names ?? services.getProjectMembers(projectId).then(
        (members) => new Map(members.map((m) => [m.uid, m.displayName])),
      ),
    ]).then(
      ([loaded, memberNames]) => {
        if (cancelled) {return;}
        setLatest((current) => new Map([...current, ...loaded]));
        setNames(memberNames);
      },
      () => {
        if (!cancelled) {setFailed(true);}
      },
    );
    return () => {
      cancelled = true;
    };
    // Keyed by what's missing, not the array, which each render rebuilds.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show, missingKeys, projectId, services, attempt]);

  const prefixOf = (item: NumberedSongbookScoreViewModel) =>
    item.score.projectId === projectId ? "" : `${item.score.projectId}/`;

  let rows: NewVersionRows;
  if (failed) {
    rows = "error";
  } else if (missing.length > 0 || !names) {
    rows = "loading";
  } else {
    rows = stale.map((item) => {
      const pinned = getScoreRevision(item);
      const newest = latest.get(latestKey(item))!;
      const summary = (
        revision: Pick<ScoreRevisionDoc, "revisionNumber" | "uploadedBy" | "notes"> & {
          id: string;
          uploadedAt?: Timestamp;
          kind?: ScoreRevisionDoc["kind"];
        },
      ): NewVersionRevision => ({
        id: revision.id,
        label: `${prefixOf(item)}v${revision.revisionNumber}`,
        revisionNumber: revision.revisionNumber,
        uploadedAt: toDate(revision.uploadedAt),
        uploaderName: names.get(revision.uploadedBy) ?? null,
        notes: revision.notes,
        reformat: revision.kind === "reformat",
      });
      return {
        scoreId: item.score.id,
        index: item.index,
        title: item.score.title,
        composer: item.score.composer,
        pinned: summary(pinned),
        latest: summary(newest),
      };
    });
  }

  return (
    <SongbookNewVersionsModalView
      show={show}
      rows={rows}
      focusScoreId={focusScoreId}
      onRetry={() => setAttempt((n) => n + 1)}
      onSave={onSave}
      onClose={onClose}
    />
  );
}
