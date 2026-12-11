import { POINTS_PER_CM } from "./pdfPreview";

/** Above this many songs, a back-sheet songbook prints its index over 2 pages. */
export const SPLIT_INDEX_SONG_THRESHOLD = 80;

export interface IndexLayoutInput {
  songCount: number;
  sectionCount: number;
  backSheetPageNumber: boolean;
}

export interface IndexLayout {
  pageCount: number;
  columnCount: number;
  maxLinesPerColumn: number;
  fontSize: number;
  columnWidth: number;
}

const CONTAINER_WIDTH = 17.17 * POINTS_PER_CM;
const CONTAINER_HEIGHT = 13 * POINTS_PER_CM;

/**
 * Columns and font size of the songbook index. Each song takes a line and
 * each section two (title and gap). Back-sheet songbooks with many songs
 * split the lines over 2 pages, so the font stays readable.
 */
export function indexLayout({
  songCount,
  sectionCount,
  backSheetPageNumber,
}: IndexLayoutInput): IndexLayout {
  const pageCount =
    backSheetPageNumber && songCount > SPLIT_INDEX_SONG_THRESHOLD ? 2 : 1;
  const linesPerPage = Math.ceil((songCount + sectionCount * 2) / pageCount);

  let columnCount = 1;
  if (linesPerPage > 80) {
    columnCount = 4;
  } else if (linesPerPage > 50) {
    columnCount = 3;
  } else if (linesPerPage > 20) {
    columnCount = 2;
  }

  const maxLinesPerColumn = Math.floor(linesPerPage / columnCount) + 2;
  return {
    pageCount,
    columnCount,
    maxLinesPerColumn,
    fontSize: Math.min(Math.floor(CONTAINER_HEIGHT / maxLinesPerColumn) - 3, 15),
    columnWidth: Math.ceil(CONTAINER_WIDTH / columnCount),
  };
}
