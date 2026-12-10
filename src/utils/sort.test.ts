import { describe, expect, it } from "vitest";
import type { ScoreViewModel } from "../../types/viewModels";
import { Timestamp } from "firebase/firestore";
import { restoreToLibrary, sortByColumn } from "./sort";

function makeScore(id: string, title: string): ScoreViewModel {
  return {
    id,
    title,
    composer: "",
    sub: "",
    tags: [],
    projectId: "p1",
    projectTitle: "",
    latestRevision: {} as ScoreViewModel["latestRevision"],
  };
}

describe("restoreToLibrary", () => {
  const a = makeScore("a", "Amélia");
  const b = makeScore("b", "Brejeiro");
  const c = makeScore("c", "Carinhoso");
  const z = makeScore("z", "Zambeta");

  it("reinserts at the correct sorted position when a sort is active", () => {
    const results = [a, c]; // already sorted asc by title
    const restored = restoreToLibrary(results, [b], {
      column: "title",
      direction: "asc",
    });
    expect(restored.map((s) => s.id)).toEqual(["a", "b", "c"]);
  });

  it("respects sort direction when reinserting", () => {
    const results = [c, a]; // already sorted desc by title
    const restored = restoreToLibrary(results, [b], {
      column: "title",
      direction: "desc",
    });
    expect(restored.map((s) => s.id)).toEqual(["c", "b", "a"]);
  });

  it("reinserts multiple scores at once, each at its sorted position", () => {
    const results = [a];
    const restored = restoreToLibrary(results, [z, c], {
      column: "title",
      direction: "asc",
    });
    expect(restored.map((s) => s.id)).toEqual(["a", "c", "z"]);
  });

  it("prepends unsorted when no sort is active", () => {
    const results = [a, c];
    const restored = restoreToLibrary(results, [b], null);
    expect(restored.map((s) => s.id)).toEqual(["b", "a", "c"]);
  });
});

describe("sortByColumn by update (Mais recentes)", () => {
  const at = (date: string) => Timestamp.fromDate(new Date(date));
  const uploaded = (id: string, title: string, date: string): ScoreViewModel => ({
    ...makeScore(id, title),
    latestRevision: { uploadedAt: at(date) } as ScoreViewModel["latestRevision"],
  });

  it("puts the most recently uploaded first, ties A to Z", () => {
    const scores = [
      uploaded("old", "Amélia", "2025-01-01"),
      uploaded("new-b", "Brejeiro", "2026-03-01"),
      uploaded("new-a", "Abre Alas", "2026-03-01"),
      uploaded("mid", "Carinhoso", "2025-06-01"),
    ];
    expect(sortByColumn(scores, "updated", "desc").map((s) => s.id))
      .toEqual(["new-a", "new-b", "mid", "old"]);
  });

  it("puts the oldest first for Mais antigas, ties A to Z", () => {
    const scores = [
      uploaded("new-b", "Brejeiro", "2026-03-01"),
      uploaded("mid", "Carinhoso", "2025-06-01"),
      uploaded("new-a", "Abre Alas", "2026-03-01"),
      uploaded("old", "Amélia", "2025-01-01"),
    ];
    expect(sortByColumn(scores, "updated", "asc").map((s) => s.id))
      .toEqual(["old", "mid", "new-a", "new-b"]);
  });

  it("uses when the score was created where no version is at hand", () => {
    const rows = [
      { title: "B", projectTitle: "", tags: [], doc: { createdAt: at("2025-01-01") } },
      { title: "A", projectTitle: "", tags: [], doc: { createdAt: at("2026-01-01") } },
    ];
    expect(sortByColumn(rows, "updated", "desc").map((r) => r.title)).toEqual(["A", "B"]);
  });
});
