// Mirrored in functions/src/saveFeaturedSongbooks.ts (separate package).
export const MAX_FEATURED_SONGBOOKS = 12;

export function orderFeaturedSongbooks<T extends { id: string }>(
  songbooks: T[],
  ids: readonly string[] | null,
): T[] {
  if (ids === null) { return songbooks; }
  const byId = new Map(songbooks.map((book) => [book.id, book]));
  return ids.flatMap((id) => {
    const book = byId.get(id);
    return book ? [book] : [];
  });
}
