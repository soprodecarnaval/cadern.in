import { collection, getDocs } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { db, functions } from "../firebase";

const SESSION_KEY = "cadernin:songbookAccesses";

/** The songbooks already counted in this browser session. */
function countedThisSession(): Set<string> {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? "[]");
    const ids = Array.isArray(saved) ? (saved as unknown[]) : [];
    return new Set(ids.filter((id): id is string => typeof id === "string"));
  } catch {
    return new Set();
  }
}

/**
 * Counts a visit to a published songbook's page, for the Biblioteca's
 * "Mais acessados" order: once per browser session, so reloading or coming
 * back to it does not count again. Never fails the page: errors are logged.
 */
export function recordSongbookAccess(songbookId: string): void {
  const counted = countedThisSession();
  if (counted.has(songbookId)) {
    return;
  }
  counted.add(songbookId);
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify([...counted]));
  } catch {
    // Storage may be unavailable (private mode): count anyway.
  }
  httpsCallable<{ songbookId: string }, null>(functions, "recordSongbookAccess")({ songbookId })
    .catch((err: unknown) => console.warn("Failed to count a songbook access", err));
}

/** How often each songbook was opened, by songbook id; songbooks never
    opened are missing. */
export async function getSongbookAccessCounts(): Promise<Record<string, number>> {
  const snap = await getDocs(collection(db, "songbookStats"));
  const counts: Record<string, number> = {};
  for (const stats of snap.docs) {
    const count: unknown = stats.get("accessCount");
    if (typeof count === "number") {
      counts[stats.id] = count;
    }
  }
  return counts;
}
