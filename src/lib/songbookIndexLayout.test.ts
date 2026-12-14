import { describe, expect, it } from "vitest";
import { indexLayout, SPLIT_INDEX_SONG_THRESHOLD } from "./songbookIndexLayout";

describe("indexLayout", () => {
  it("keeps a one-page index without back sheets, however many songs", () => {
    const layout = indexLayout({ songCount: 120, sectionCount: 5, backSheetPageNumber: false });
    expect(layout.pageCount).toBe(1);
    expect(layout.columnCount).toBe(4);
  });

  it("keeps a one-page index with back sheets at the threshold", () => {
    const layout = indexLayout({
      songCount: SPLIT_INDEX_SONG_THRESHOLD,
      sectionCount: 5,
      backSheetPageNumber: true,
    });
    expect(layout.pageCount).toBe(1);
  });

  it("splits the index over 2 pages with back sheets above the threshold", () => {
    const single = indexLayout({ songCount: 120, sectionCount: 5, backSheetPageNumber: false });
    const split = indexLayout({ songCount: 120, sectionCount: 5, backSheetPageNumber: true });
    expect(split.pageCount).toBe(2);
    // 130 lines over 2 pages: 65 a page in 3 columns, so a larger font.
    expect(split.columnCount).toBe(3);
    expect(split.maxLinesPerColumn).toBe(23);
    expect(split.fontSize).toBeGreaterThan(single.fontSize);
  });

  it("fits every line in the pages it plans", () => {
    for (const songCount of [81, 100, 150, 200]) {
      const layout = indexLayout({ songCount, sectionCount: 8, backSheetPageNumber: true });
      const capacity = layout.pageCount * layout.columnCount * (layout.maxLinesPerColumn + 1);
      expect(capacity).toBeGreaterThanOrEqual(songCount + 8 * 2);
    }
  });
});
