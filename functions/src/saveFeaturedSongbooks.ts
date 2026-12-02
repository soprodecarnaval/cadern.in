import { getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { parseCaderninUid, SITE_IDENTITY_PATH } from "./siteIdentity";

// Mirrored in src/lib/featuredSongbookSelection.ts.
const MAX_FEATURED_SONGBOOKS = 12;
const SETTINGS_PATH = "siteSettings/featuredSongbooks";
type Caller = { uid: string; emailVerified: boolean };

const isDocumentId = (id: unknown): id is string =>
  typeof id === "string" && !!id.trim() && id !== "." && id !== ".." &&
  !id.includes("/") && !/^__.*__$/.test(id) && Buffer.byteLength(id) <= 1500;

/**
 * Validate and save the public carousel configuration.
 * @param {Caller | undefined} caller Caller identity.
 * @param {unknown} data Proposed ordered songbook IDs.
 * @return {Promise<void>}
 */
export async function saveFeaturedSongbooksHandler(
  caller: Caller | undefined,
  data: unknown,
): Promise<void> {
  if (!caller) {
    throw new HttpsError("unauthenticated", "Sign in to edit the carousel.");
  }
  if (!caller.emailVerified) {
    throw new HttpsError("permission-denied", "Only the verified site owner.");
  }
  const db = getFirestore();
  await db.runTransaction(async (transaction) => {
    // Check the UID in the write transaction, including on retry after
    // a concurrent identity change.
    const identity = await transaction.get(db.doc(SITE_IDENTITY_PATH));
    const ownerUid = parseCaderninUid(identity.get("caderninUid"));
    if (caller.uid !== ownerUid) {
      throw new HttpsError("permission-denied", "Only the site owner.");
    }
    const ids = (data as { songbookIds?: unknown } | null)?.songbookIds;
    if (!Array.isArray(ids) || ids.length > MAX_FEATURED_SONGBOOKS ||
        !ids.every(isDocumentId) ||
        new Set(ids).size !== ids.length) {
      throw new HttpsError("invalid-argument",
        `Expected up to ${MAX_FEATURED_SONGBOOKS} distinct songbook IDs.`);
    }

    const songbooks = ids.length ? await transaction.getAll(
      ...ids.map((id) => db.collection("songbooks").doc(id)),
    ) : [];
    const projects = new Set<string>();
    for (const songbook of songbooks) {
      const projectId = songbook.get("projectId");
      if (!isDocumentId(projectId) || songbook.get("isPublished") !== true ||
          songbook.get("deletedAt") !== null) {
        throw new HttpsError("failed-precondition",
          "All featured songbooks must be published.");
      }
      projects.add(projectId);
    }
    if (projects.size) {
      const snapshots = await transaction.getAll(
        ...Array.from(projects, (id) => db.collection("projects").doc(id)),
      );
      if (snapshots.some((snap) => !snap.exists || snap.get("deletedAt"))) {
        throw new HttpsError("failed-precondition",
          "All featured songbooks must be in live projects.");
      }
    }
    transaction.set(db.doc(SETTINGS_PATH), { songbookIds: ids });
  });
}

export const saveFeaturedSongbooks = onCall((request) =>
  saveFeaturedSongbooksHandler(
    request.auth && {
      uid: request.auth.uid,
      emailVerified: request.auth.token.email_verified === true,
    },
    request.data,
  ),
);
