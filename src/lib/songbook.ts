import type {
  SongbookDoc,
  SongbookEntry,
  SongbookRevisionContent,
  SongbookScoreEntry,
  SongbookRevisionDoc,
} from "../../types/docs";
import type {
  NumberedSongbookItemViewModel,
  ScoreViewModel,
  ScoreRevisionViewModel,
  SongbookScoreViewModel,
  SongbookSectionViewModel,
  SongbookItemViewModel,
} from "../../types/viewModels";

/** Older publications followed the current version until the first edit. */
export function publishedSongbookRevisionId(book: SongbookDoc): string | undefined {
  return book.isPublished ? book.publication?.revisionId ?? book.currentRevisionId : undefined;
}

/** The public reader, cover and print dialog agree. Members can also open drafts. */
export function readerRevisionId(book: SongbookDoc): string {
  return publishedSongbookRevisionId(book) ?? book.currentRevisionId;
}

// Shown under the index (PDF and web) when a saved songbook pins scores that
// were deleted since (collab-flow §5.7).
export const REMOVED_SCORES_NOTE =
  "Partituras riscadas foram removidas do acervo.";

export const isSongbookSection = (
  item: SongbookItemViewModel,
): item is SongbookSectionViewModel => item.type === "section";

export const songbookScore = (
  score: ScoreViewModel,
): SongbookScoreViewModel => ({
  type: "score",
  score,
});

export const songbookSection = (title: string): SongbookSectionViewModel => ({
  type: "section",
  title,
});

export const getScoreRevision = (
  item: SongbookScoreViewModel,
): ScoreRevisionViewModel => item.revision ?? item.score.latestRevision;

export function songbookScoreVersionLabel(
  item: SongbookScoreViewModel,
  songbookProjectId?: string,
): string {
  const version = `v${getScoreRevision(item).revisionNumber}`;
  return item.score.projectId === songbookProjectId
    ? version
    : `${item.score.projectId}/${version}`;
}

/**
 * Numbers a list's scores by position, sections excluded — the numbering a
 * saved revision freezes and every PDF prints.
 */
export function numberSongbookItems(
  items: SongbookItemViewModel[],
): NumberedSongbookItemViewModel[] {
  let index = 0;
  return items.map((item) =>
    isSongbookSection(item) ? item : { ...item, index: ++index },
  );
}

/**
 * A builder list as songbook revision content: entries in list order, scores
 * numbered by position, and each score pinned to the revision the builder
 * shows. A score may appear only once (pins are keyed by score id).
 */
export function toSongbookRevisionContent(
  items: SongbookItemViewModel[],
  covers: SongbookRevisionContent["covers"] = {},
): SongbookRevisionContent {
  const pins: Record<string, string> = {};
  const entries: SongbookEntry[] = numberSongbookItems(items).map(
    (item, order) => {
      if (isSongbookSection(item)) {
        return { type: "section", title: item.title, order };
      }
      if (pins[item.score.id]) {
        throw new Error(`"${item.score.title}" aparece mais de uma vez`);
      }
      pins[item.score.id] = getScoreRevision(item).id;
      return {
        type: "score",
        scoreId: item.score.id,
        order,
        index: item.index,
      };
    },
  );
  return { entries, pins, covers };
}

/**
 * A revision back as a builder list, with each score's frozen number and
 * whether it was deleted since. `scores` holds each pinned score at its pinned
 * revision; entries whose score can't be found are skipped.
 */
export function fromSongbookRevision(
  revision: Pick<SongbookRevisionDoc, "entries">,
  scores: Map<
    string,
    { score: ScoreViewModel; deleted: boolean; latestRevisionId?: string }
  >,
): NumberedSongbookItemViewModel[] {
  return [...revision.entries]
    .sort((a, b) => a.order - b.order)
    .flatMap((entry): NumberedSongbookItemViewModel[] => {
      if (entry.type === "section") {
        return [songbookSection(entry.title)];
      }
      const pinned = scores.get(entry.scoreId);
      return pinned
        ? [
            {
              ...songbookScore(pinned.score),
              index: entry.index,
              deleted: pinned.deleted,
              latestRevisionId: pinned.latestRevisionId,
            },
          ]
        : [];
    });
}

/** A newer version of the score exists than the one the songbook pins. */
export const hasNewerVersion = (item: SongbookScoreViewModel): boolean =>
  !item.deleted &&
  !!item.latestRevisionId &&
  item.latestRevisionId !== getScoreRevision(item).id;

/** The note a re-pin saves when no one writes one: the scores it updates. */
export const repinNote = (titles: string[]): string =>
  `atualiza: ${titles.join(", ")}`;

/**
 * The current revision's content with the given scores re-pinned to their
 * latest version — the one change editors may make (collab-flow §5.5) — and
 * its note: the one given, or else one naming the scores.
 */
export function repinnedContent(
  current: SongbookRevisionContent,
  items: SongbookItemViewModel[],
  scoreIds: string[],
  note?: string,
): { content: SongbookRevisionContent; note: string } {
  const pins = { ...current.pins };
  const titles: string[] = [];
  for (const item of items) {
    if (
      !isSongbookSection(item) &&
      scoreIds.includes(item.score.id) &&
      hasNewerVersion(item)
    ) {
      pins[item.score.id] = item.latestRevisionId!;
      titles.push(item.score.title);
    }
  }
  return {
    content: { entries: current.entries, pins, covers: current.covers },
    note: note?.trim() || repinNote(titles),
  };
}

/**
 * The current revision's content with one score pinned to a specific
 * revision — a contextual exporter upload (010), which knows the exact
 * revision it just created rather than comparing against "latest".
 */
export function pinnedToRevision(
  current: SongbookRevisionContent,
  scoreId: string,
  revisionId: string,
  title: string,
): { content: SongbookRevisionContent; note: string } {
  return {
    content: {
      entries: current.entries,
      pins: { ...current.pins, [scoreId]: revisionId },
      covers: current.covers,
    },
    note: `atualiza: ${title}`,
  };
}

/**
 * The current revision's content with one score added at the end (Editar's
 * "Enviar partitura"), pinned to the revision just sent. A score already in
 * the songbook is only re-pinned.
 */
export function appendedToRevision(
  current: SongbookRevisionContent,
  scoreId: string,
  revisionId: string,
  title: string,
): { content: SongbookRevisionContent; note: string } {
  const scores = current.entries.filter((e): e is SongbookScoreEntry => e.type === "score");
  if (scores.some((e) => e.scoreId === scoreId)) {
    return pinnedToRevision(current, scoreId, revisionId, title);
  }
  const order = Math.max(-1, ...current.entries.map((e) => e.order)) + 1;
  const index = Math.max(0, ...scores.map((e) => e.index)) + 1;
  return {
    content: {
      ...current,
      entries: [...current.entries, { type: "score", scoreId, order, index }],
      pins: { ...current.pins, [scoreId]: revisionId },
    },
    note: `adiciona: ${title}`,
  };
}
