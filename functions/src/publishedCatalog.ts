import type { DocumentData } from "firebase-admin/firestore";
import {
  CATALOG_REVISION_FIELDS, CATALOG_SCORE_FIELDS, CATALOG_VERSION,
  type Catalog, type CatalogRevision, type CatalogScore,
} from "./catalogFormat";

export type StoredDoc = { id: string; data: DocumentData };
export type RevisionRef = { scoreId: string; revisionId: string };

const millis = (value: { toMillis(): number } | null | undefined) =>
  value?.toMillis() ?? 0;

const pick = <K extends string>(data: DocumentData, fields: readonly K[]) =>
  Object.fromEntries(fields.filter((field) => data[field] !== undefined)
    .map((field) => [field, data[field]])) as Partial<Record<K, unknown>>;

const isPublic = (score: DocumentData | undefined) =>
  !!score?.published && !score.deletedAt;

/**
 * Builds the catalog from every project and score. Published revisions never
 * change, so those already in `previous` aren't read again.
 * @param {number} builtAt When the documents were read.
 * @param {StoredDoc[]} projects Every project.
 * @param {StoredDoc[]} scores Every score, unpublished ones included.
 * @param {Function} readRevisions Reads revisions, in order; undefined for
 *   those that don't exist.
 * @param {Catalog | null} previous A catalog to reuse revisions from.
 * @return {Promise<Catalog>} The catalog.
 */
export async function buildCatalog(
  builtAt: number,
  projects: StoredDoc[],
  scores: StoredDoc[],
  readRevisions: (refs: RevisionRef[]) =>
    Promise<(DocumentData | undefined)[]>,
  previous: Catalog | null,
): Promise<Catalog> {
  const live = new Map(projects.filter(({ data }) => !data.deletedAt)
    .map(({ id, data }) => [id, data.title as string]));
  const shown = scores.filter(({ data }) =>
    isPublic(data) && live.has(data.projectId));

  const revisions = new Map<string, CatalogRevision>();
  const known = new Map(previous?.scores.map((s) => [s.id, s.revision]));
  const missing: RevisionRef[] = [];
  for (const { id, data } of shown) {
    const revisionId = data.published.revisionId as string;
    const reusable = known.get(id);
    if (reusable?.id === revisionId) {
      revisions.set(id, reusable);
    } else {
      missing.push({ scoreId: id, revisionId });
    }
  }
  const read = missing.length ? await readRevisions(missing) : [];
  missing.forEach(({ scoreId, revisionId }, index) => {
    const data = read[index];
    if (data) {
      revisions.set(scoreId, {
        ...pick(data, CATALOG_REVISION_FIELDS),
        id: revisionId,
        uploadedAt: millis(data.uploadedAt),
      });
    }
  });

  const catalogScores = shown.flatMap(({ id, data }): CatalogScore[] => {
    const revision = revisions.get(id);
    return revision ? [{
      ...pick(data, CATALOG_SCORE_FIELDS),
      id,
      projectId: data.projectId,
      createdAt: millis(data.createdAt),
      revision,
    }] : [];
  });

  const sources = new Map(scores.map(({ id, data }) =>
    [id, data.forkedFrom?.scoreId as string | undefined]));
  const parents = new Map<string, string>();
  for (const { id } of catalogScores) {
    let child = id;
    let parent = sources.get(child);
    // Stops at a chain already walked, which also ends cycles.
    while (parent && !parents.has(child)) {
      parents.set(child, parent);
      child = parent;
      parent = sources.get(child);
    }
  }

  const used = new Set(catalogScores.map((score) => score.projectId));
  return {
    version: CATALOG_VERSION,
    builtAt,
    projects: [...live].filter(([id]) => used.has(id))
      .map(([id, title]) => ({ id, title })),
    scores: catalogScores,
    parents: Object.fromEntries(parents),
  };
}

const differs = (a: unknown, b: unknown) =>
  JSON.stringify(a ?? null) !== JSON.stringify(b ?? null);

/**
 * Whether a score write changes the catalog. Uploads and drafts of scores
 * nobody can see don't.
 * @param {DocumentData | undefined} before Its data before the write.
 * @param {DocumentData | undefined} after Its data after the write.
 * @return {boolean} Whether to rebuild.
 */
export function scoreChangesCatalog(
  before: DocumentData | undefined,
  after: DocumentData | undefined,
): boolean {
  if (!isPublic(before) && !isPublic(after)) {
    return false;
  }
  return isPublic(before) !== isPublic(after) ||
    differs(before?.published.revisionId, after?.published.revisionId) ||
    differs(before?.forkedFrom?.scoreId, after?.forkedFrom?.scoreId) ||
    (["projectId", ...CATALOG_SCORE_FIELDS] as const).some((field) =>
      differs(before?.[field], after?.[field]));
}

/**
 * Whether a project write changes the catalog. A new project has no scores.
 * @param {DocumentData | undefined} before Its data before the write.
 * @param {DocumentData | undefined} after Its data after the write.
 * @return {boolean} Whether to rebuild.
 */
export function projectChangesCatalog(
  before: DocumentData | undefined,
  after: DocumentData | undefined,
): boolean {
  return !!before && (!after || before.title !== after.title ||
    !before.deletedAt !== !after.deletedAt);
}
