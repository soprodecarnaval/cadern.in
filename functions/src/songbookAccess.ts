import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";

/**
 * Where a songbook's access count lives: apart from the songbook, so
 * counting does not trigger the songbook's own write handlers.
 * @param {string} songbookId The songbook.
 * @return {string} The stats document's path.
 */
export const songbookStatsPath = (songbookId: string) =>
  `songbookStats/${songbookId}`;

/**
 * Counts one visit to a published songbook's page, for the Biblioteca's
 * "Mais acessados" order. Anyone may call it, signed in or not: the page
 * calls it once per browser session and songbook. Drafts, deleted songbooks
 * and unknown ids are not counted.
 * @param {unknown} data The request payload: `{ songbookId }`.
 * @return {Promise<void>} Resolves once counted.
 */
export async function recordSongbookAccessHandler(
  data: unknown,
): Promise<void> {
  const { songbookId } = (data ?? {}) as { songbookId?: unknown };
  if (typeof songbookId !== "string" || !songbookId ||
      songbookId.includes("/")) {
    throw new HttpsError("invalid-argument", "songbookId.");
  }
  const db = getFirestore();
  const songbook = await db.collection("songbooks").doc(songbookId).get();
  if (!songbook.exists || songbook.get("isPublished") !== true ||
      songbook.get("deletedAt")) {
    throw new HttpsError("not-found", "Songbook not found.");
  }
  await db.doc(songbookStatsPath(songbookId)).set(
    { accessCount: FieldValue.increment(1) },
    { merge: true },
  );
}
