// Shared by the browser fallback and the catalog builder; no Firebase SDK.
export const PUBLISHED_REVISION_FIELD = "published.revisionId";

export type ScoreParents = ReadonlyMap<string, string | undefined>;
export type ReadScoreParents = (ids: string[]) => Promise<ScoreParents>;

/**
 * Follow only the ancestry of scores that will appear in the catalog. Known
 * documents include candidates that won't appear (e.g. soft-deleted scores).
 * Fetch the missing documents in waves, at most once per ID.
 * @param {string[]} roots Catalog score IDs, in catalog order.
 * @param {ScoreParents} known Parent links from the published-score query.
 * @param {ReadScoreParents} readMissing Reads extra ancestors by exact ID.
 * @return {Promise<Record<string, string>>} Reachable links, in catalog order.
 */
export async function catalogParents(
  roots: readonly string[],
  known: ScoreParents,
  readMissing?: ReadScoreParents,
): Promise<Record<string, string>> {
  const sources = new Map(known);
  const visited = new Set(roots);
  let wave = [...visited];
  while (wave.length) {
    if (readMissing) {
      const missing = wave.filter((id) => !sources.has(id));
      if (missing.length) {
        for (const [id, parent] of await readMissing(missing)) {
          sources.set(id, parent);
        }
      }
    }
    const next: string[] = [];
    for (const id of wave) {
      const parent = sources.get(id);
      if (parent && !visited.has(parent)) {
        visited.add(parent);
        next.push(parent);
      }
    }
    wave = next;
  }

  // Emit as before: walk each root's chain before starting the next root.
  const links = new Map<string, string>();
  for (const id of roots) {
    let child = id;
    let parent = sources.get(child);
    while (parent && !links.has(child)) {
      links.set(child, parent);
      child = parent;
      parent = sources.get(child);
    }
  }
  return Object.fromEntries(links);
}

/**
 * Restore the old collection scan's document-ID order. The inequality
 * query orders by the revision field first; Firestore uses UTF-8 for names.
 * @param {T[]} docs The query results.
 * @return {T[]} The documents in Firestore document-ID order.
 */
export function inDocumentIdOrder<T extends { id: string }>(
  docs: readonly T[],
): T[] {
  const encoder = new TextEncoder();
  return docs.map((doc) => ({ doc, id: encoder.encode(doc.id) }))
    .sort(({ id: a }, { id: b }) => {
      for (let i = 0; i < Math.min(a.length, b.length); i++) {
        if (a[i] !== b[i]) {
          return a[i] - b[i];
        }
      }
      return a.length - b.length;
    }).map(({ doc }) => doc);
}
