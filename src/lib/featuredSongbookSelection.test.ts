import { describe, expect, it } from "vitest";
import { orderFeaturedSongbooks } from "./featuredSongbookSelection";

const all = [{ id: "a" }, { id: "b" }, { id: "c" }];

describe("home carousel selection", () => {
  it("keeps the fallback order when no selection was saved", () => {
    expect(orderFeaturedSongbooks(all, null)).toEqual(all);
  });

  it("honors saved order without replacing missing or unpublished entries", () => {
    expect(orderFeaturedSongbooks(all, ["c", "missing", "a"])).toEqual([
      { id: "c" }, { id: "a" },
    ]);
  });

  it("honors an intentionally empty selection", () => {
    expect(orderFeaturedSongbooks(all, [])).toEqual([]);
  });
});
