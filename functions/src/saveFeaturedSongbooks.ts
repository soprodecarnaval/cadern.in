import { getFirestore } from "firebase-admin/firestore";
import { defineString } from "firebase-functions/params";
import { HttpsError, onCall } from "firebase-functions/v2/https";

const caderninUid = defineString("CADERNIN_UID", { default: "" });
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
 * @param {string} ownerUid Configured site owner UID.
 * @param {unknown} data Proposed ordered songbook IDs.
 * @return {Promise<void>}
 */
export async function saveFeaturedSongbooksHandler(
  caller: Caller | undefined,
  ownerUid: string,
  data: unknown,
): Promise<void> {
  if (!caller) {
    throw new HttpsError("unauthenticated", "Sign in to edit the carousel.");
  }
  if (!ownerUid || caller.uid !== ownerUid || !caller.emailVerified) {
    throw new HttpsError("permission-denied", "Only the verified site owner.");
  }
  const ids = (data as { songbookIds?: unknown } | null)?.songbookIds;
  if (!Array.isArray(ids) || ids.length > MAX_FEATURED_SONGBOOKS ||
      !ids.every(isDocumentId) ||
      new Set(ids).size !== ids.length) {
    throw new HttpsError("invalid-argument",
      `Expected up to ${MAX_FEATURED_SONGBOOKS} distinct songbook IDs.`);
  }

  const db = getFirestore();
  await db.runTransaction(async (transaction) => {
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
    caderninUid.value(),
    request.data,
  ),
);
