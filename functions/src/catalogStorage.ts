import { gzipSync } from "node:zlib";
import type { DocumentSnapshot, Firestore } from "firebase-admin/firestore";
import type { getStorage } from "firebase-admin/storage";
import { CATALOG_PATH, CATALOG_VERSION, type Catalog } from "./catalogFormat";
import { inDocumentIdOrder, PUBLISHED_REVISION_FIELD } from "./catalogLineage";
import { buildCatalog, type StoredDoc } from "./publishedCatalog";

type Bucket = ReturnType<ReturnType<typeof getStorage>["bucket"]>;

type CatalogReads = {
  projects: number;
  publishedScores: number;
  ancestors: number;
  revisions: number;
};

// Browsers may show a catalog this old after a rebuild.
const CACHE_SECONDS = 60;

const codeOf = (err: unknown) => Number((err as { code?: unknown }).code);

/**
 * The stored catalog's generation and build time, without downloading it.
 * @param {Bucket} bucket The app's bucket.
 * @return {Promise<object>} Generation 0 when there is no file.
 */
async function currentCatalog(
  bucket: Bucket,
): Promise<{ generation: number | string; builtAt: number }> {
  try {
    const [metadata] = await bucket.file(CATALOG_PATH).getMetadata();
    return {
      generation: metadata.generation ?? 0,
      builtAt: Number(metadata.metadata?.builtAt) || 0,
    };
  } catch (err) {
    if (codeOf(err) !== 404) {
      throw err;
    }
    return { generation: 0, builtAt: 0 };
  }
}

/**
 * Whether the stored catalog was read after a write, and so includes it. Takes
 * the document because an event's own time may be cut to the second, hiding a
 * write made just after the read. A deletion has no exact time: assume not.
 * @param {Bucket} bucket The app's bucket.
 * @param {DocumentSnapshot | undefined} after The document as written.
 * @return {Promise<boolean>} Whether a rebuild would change nothing.
 */
export async function catalogIncludes(
  bucket: Bucket,
  after: DocumentSnapshot | undefined,
): Promise<boolean> {
  const writtenAt = after?.updateTime?.toMillis();
  // Strictly after: the same millisecond may be either side of the read.
  return writtenAt !== undefined &&
    (await currentCatalog(bucket)).builtAt > writtenAt;
}

/**
 * The stored catalog, to reuse revisions from. An unreadable one only costs
 * reading them all again.
 * @param {Bucket} bucket The app's bucket.
 * @param {number | string} generation The generation to read.
 * @return {Promise<Catalog | null>} The catalog, or null.
 */
async function readCatalog(
  bucket: Bucket,
  generation: number | string,
): Promise<Catalog | null> {
  try {
    const [bytes] = await bucket.file(CATALOG_PATH, { generation }).download();
    const catalog = JSON.parse(bytes.toString("utf8")) as Catalog;
    return catalog.version === CATALOG_VERSION &&
      Array.isArray(catalog.scores) ? catalog : null;
  } catch {
    return null;
  }
}

/**
 * Reads the database at one instant and replaces the stored catalog. Fails if
 * another rebuild replaced it meanwhile, so an older one never wins.
 * @param {Firestore} db The database.
 * @param {Bucket} bucket The app's bucket.
 * @param {object} options `full` rereads every revision; `dryRun` only builds.
 * @return {Promise<object>} The catalog, compressed size and document counts.
 */
export async function rebuildCatalog(
  db: Firestore,
  bucket: Bucket,
  options: { full?: boolean; dryRun?: boolean } = {},
): Promise<{ catalog: Catalog; bytes: number; reads: CatalogReads }> {
  const { generation } = await currentCatalog(bucket);
  const previous = options.full || !generation ? null :
    await readCatalog(bucket, generation);

  const { catalog, reads } = await db.runTransaction(async (tx) => {
    const projects = await tx.get(db.collection("projects"));
    const scores = await tx.get(db.collection("scores")
      .where(PUBLISHED_REVISION_FIELD, "!=", null));
    const reads = {
      projects: projects.size, publishedScores: scores.size,
      ancestors: 0, revisions: 0,
    };
    const stored = (snap: typeof scores): StoredDoc[] =>
      snap.docs.map((doc) => ({ id: doc.id, data: doc.data() }));
    const catalog = await buildCatalog(
      Math.min(projects.readTime.toMillis(), scores.readTime.toMillis()),
      stored(projects), inDocumentIdOrder(stored(scores)),
      async (refs) => {
        reads.revisions += refs.length;
        return (await tx.getAll(...refs.map(({ scoreId, revisionId }) =>
          db.doc(`scores/${scoreId}/scoreRevisions/${revisionId}`))))
          .map((doc) => doc.data());
      },
      previous,
      async (ids) => {
        reads.ancestors += ids.length;
        const docs = await tx.getAll(...ids.map((id) => db.doc(`scores/${id}`)),
          { fieldMask: ["forkedFrom.scoreId"] });
        return new Map(docs.map((doc) => [doc.id,
          doc.get("forkedFrom.scoreId") as string | undefined]));
      },
    );
    return { catalog, reads };
  }, { readOnly: true });

  const body = gzipSync(JSON.stringify(catalog));
  if (!options.dryRun) {
    await bucket.file(CATALOG_PATH).save(body, {
      resumable: false,
      preconditionOpts: { ifGenerationMatch: generation },
      metadata: {
        contentType: "application/json",
        contentEncoding: "gzip",
        cacheControl: `public, max-age=${CACHE_SECONDS}`,
        metadata: { builtAt: String(catalog.builtAt) },
      },
    });
  }
  return { catalog, bytes: body.length, reads };
}

/**
 * Joins calls made close together: those arriving while a run is still
 * waiting to start share it, and later ones start another.
 * @param {number} delayMs How long to wait for more calls.
 * @param {Function} run The work.
 * @return {Function} The joined version of `run`.
 */
export function joinCalls(
  delayMs: number,
  run: () => Promise<unknown>,
): () => Promise<void> {
  let waiting: Promise<void> | null = null;
  return () => {
    waiting ??= (async () => {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      waiting = null;
      await run();
    })();
    return waiting;
  };
}
