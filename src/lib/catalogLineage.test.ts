import { describe, expect, it, vi } from "vitest";
import { catalogParents, inDocumentIdOrder } from "../../functions/src/catalogLineage";

describe("catalogParents", () => {
  it("reads shared ancestors once, keeps missing links, and terminates on cycles", async () => {
    const readMissing = vi.fn((ids: string[]) => Promise.resolve(new Map(
      ids.filter((id) => id !== "missing")
        .map((id) => [id, id === "old" ? "missing" : "cycle"] as const),
    )));

    const parents = await catalogParents(["a", "b", "c"], new Map([
      ["a", "old"], ["b", "old"], ["c", "loop"], ["loop", "cycle"],
      ["irrelevant", "do-not-read"],
    ]), readMissing);

    expect(parents).toEqual({
      a: "old", old: "missing", b: "old", c: "loop", loop: "cycle", cycle: "cycle",
    });
    expect(readMissing.mock.calls.flatMap(([ids]) => ids)).toEqual(["old", "missing", "cycle"]);
  });
});

describe("inDocumentIdOrder", () => {
  it("restores Firestore's byte order even for supplementary Unicode", () => {
    const ids = ["😀", "a2", "\ue000", "a1", "a"];
    expect(inDocumentIdOrder(ids.map((id) => ({ id }))).map(({ id }) => id))
      .toEqual(["a", "a1", "a2", "\ue000", "😀"]);
  });
});
