import { doc, getDoc } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { z } from "zod";
import { db, functions } from "../firebase";
import { getAllProjects, getProjectBySlug, getPublishedSongbooks, getSongbookById } from "./db";
import { MAX_FEATURED_SONGBOOKS, orderFeaturedSongbooks } from "./featuredSongbookSelection";

const SETTINGS_PATH = "siteSettings/featuredSongbooks";
const settingsSchema = z.object({
  songbookIds: z.array(z.string().min(1)).max(MAX_FEATURED_SONGBOOKS),
});

export const canCurateHome = (uid: string | undefined) =>
  !!uid && uid === import.meta.env.VITE_CADERNIN_UID;

/** Null means no choice has been saved; [] is an intentional empty carousel. */
async function getFeaturedIds(): Promise<string[] | null> {
  const snap = await getDoc(doc(db, SETTINGS_PATH));
  return snap.exists() ? settingsSchema.parse(snap.data()).songbookIds : null;
}

export async function getHomeSongbooks(curationEnabled: boolean) {
  if (!curationEnabled) {
    return getPublishedSongbooks(MAX_FEATURED_SONGBOOKS);
  }
  const ids = await getFeaturedIds();
  // Rules reject an ID-in query if one of its documents has been unpublished.
  // Individual reads let us skip those entries, and the explicit filter keeps
  // the result public-only even for users who have access to drafts.
  const songbooks = ids === null
    ? await getPublishedSongbooks(MAX_FEATURED_SONGBOOKS)
    : (await Promise.all(ids.map(getSongbookById))).filter(
      (book): book is NonNullable<typeof book> =>
        book !== null && book.isPublished && book.deletedAt === null,
    );
  const projectIds = [...new Set(songbooks.map((book) => book.projectId))];
  const projects = await Promise.all(projectIds.map(getProjectBySlug));
  const liveProjects = new Set(projects.flatMap((p) => p && !p.deletedAt ? [p.id] : []));
  const liveBooks = songbooks.filter((book) => liveProjects.has(book.projectId));
  return orderFeaturedSongbooks(liveBooks, ids);
}

export async function getCurationDraft() {
  const [ids, songbooks, projects] = await Promise.all([
    getFeaturedIds(),
    getPublishedSongbooks(),
    getAllProjects(),
  ]);
  const titles = new Map(projects.map((p) => [p.id, p.title]));
  const choices = songbooks.flatMap((book) => {
    const projectTitle = titles.get(book.projectId);
    return projectTitle === undefined ? [] : [
      { id: book.id, title: book.title, projectTitle },
    ];
  });
  const available = new Set(choices.map((choice) => choice.id));
  // Firestore's default order for the limited fallback is document ID, not
  // updatedAt. Use the same query as home rather than slicing the full list.
  const initialIds = ids ?? (await getPublishedSongbooks(MAX_FEATURED_SONGBOOKS))
    .filter((book) => available.has(book.id)).map((book) => book.id);
  return { choices, initialIds, configured: ids !== null };
}

export async function saveCuration(songbookIds: string[]) {
  await httpsCallable<{ songbookIds: string[] }, null>(functions, "saveFeaturedSongbooks")({ songbookIds });
}
