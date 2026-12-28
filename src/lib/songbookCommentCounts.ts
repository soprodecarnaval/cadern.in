import type { SongbookItemViewModel } from "../../types/viewModels";
import { eachWithLimit } from "./concurrency";
import { getScoreRevision, isSongbookSection } from "./songbook";

export type CountComments = typeof import("./db").countComments;
export type PinnedCommentCounts = ReadonlyMap<string, number | "restricted" | "error">;

/** Counts are keyed by score within one songbook snapshot (one pin per score). */
export async function loadPinnedCommentCounts(
  items: readonly SongbookItemViewModel[],
  countComments: CountComments,
  signal: AbortSignal,
): Promise<PinnedCommentCounts> {
  const counts = new Map<string, number | "restricted" | "error">();
  await eachWithLimit(items, 8, async (item) => {
    if (signal.aborted || isSongbookSection(item) || item.deleted) {
      return;
    }
    const scoreId = item.score.id;
    try {
      counts.set(scoreId, await countComments(scoreId, getScoreRevision(item).id));
    } catch (error) {
      const restricted = typeof error === "object" && error !== null &&
        "code" in error && error.code === "permission-denied";
      counts.set(scoreId, restricted ? "restricted" : "error");
    }
  });
  return counts;
}

export function summarizePinnedCommentCounts(
  items: readonly SongbookItemViewModel[],
  counts: PinnedCommentCounts | undefined,
): number | "loading" | "unavailable" {
  let total = 0;
  for (const item of items) {
    if (isSongbookSection(item) || item.deleted) {
      continue;
    }
    const count = counts?.get(item.score.id);
    if (typeof count !== "number") {
      return counts ? "unavailable" : "loading";
    }
    total += count;
  }
  return total;
}
