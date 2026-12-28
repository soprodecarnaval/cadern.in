import { describe, expect, it, vi } from "vitest";
import type { SongbookScoreViewModel } from "../../types/viewModels";
import { songbookSection } from "./songbook";
import { loadPinnedCommentCounts, summarizePinnedCommentCounts, type CountComments } from "./songbookCommentCounts";

function song(id: string, options: Partial<SongbookScoreViewModel> = {}): SongbookScoreViewModel {
  return {
    type: "score",
    score: { id, latestRevision: { id: `${id}-latest` } } as SongbookScoreViewModel["score"],
    ...options,
  };
}

describe("pinned comment counts", () => {
  it("queries live scores at their pins, includes zeros, and ignores removed scores and headings", async () => {
    const older = song("older", { revision: { id: "older-pinned" } as SongbookScoreViewModel["revision"] });
    const current = song("current");
    const items = [songbookSection("Sambas"), older, current, song("removed", { deleted: true })];
    const count = vi.fn<CountComments>((id) => Promise.resolve(id === "older" ? 3 : 0));
    const counts = await loadPinnedCommentCounts(items, count, new AbortController().signal);

    expect(count.mock.calls).toEqual([["older", "older-pinned"], ["current", "current-latest"]]);
    expect(counts).toEqual(new Map([["older", 3], ["current", 0]]));
    expect(summarizePinnedCommentCounts(items, counts)).toBe(3);
    expect(summarizePinnedCommentCounts([current], counts)).toBe(0);
  });

  it("keeps readable counts but never reports a partial total as complete", async () => {
    const readable = song("readable");
    const items = [song("restricted"), readable, song("failed")];
    const count = vi.fn<CountComments>((id) => {
      if (id === "restricted") {
        return Promise.reject(Object.assign(new Error("Not allowed"), { code: "permission-denied" }));
      }
      if (id === "failed") {
        return Promise.reject(new Error("Offline"));
      }
      return Promise.resolve(2);
    });
    expect(summarizePinnedCommentCounts(items, undefined)).toBe("loading");
    const counts = await loadPinnedCommentCounts(items, count, new AbortController().signal);

    expect(Object.fromEntries(counts)).toEqual({ restricted: "restricted", readable: 2, failed: "error" });
    expect(summarizePinnedCommentCounts(items, counts)).toBe("unavailable");
    expect(summarizePinnedCommentCounts([readable], counts)).toBe(2);
    expect(summarizePinnedCommentCounts([song("removed", { deleted: true })], undefined)).toBe(0);
  });

  it("bounds parallel reads and stops starting requests for an abandoned snapshot", async () => {
    const controller = new AbortController();
    const items = Array.from({ length: 20 }, (_, index) => song(`score-${index}`));
    let finish!: (count: number) => void;
    const pending = new Promise<number>((resolve) => { finish = resolve; });
    const count = vi.fn<CountComments>(() => pending);
    const loading = loadPinnedCommentCounts(items, count, controller.signal);

    expect(count).toHaveBeenCalledTimes(8);
    controller.abort();
    finish(0);
    await loading;
    expect(count).toHaveBeenCalledTimes(8);
  });
});
