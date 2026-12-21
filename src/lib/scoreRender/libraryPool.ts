import type { ScoreLibrary } from "../browserScore/types";
import type { libraryOptionsFor } from "./profile";

export type PoolOptions = ReturnType<typeof libraryOptionsFor> & { partPlayback: boolean };

/**
 * Score libraries shared by the scores of one job, one per distinct option set. Each score opens and
 * disposes its own session; a library is replaced after `maxUses` scores, or at once after a failure,
 * so a worker's memory or a broken state can't carry far.
 */
export function libraryPool(
  create: (options: PoolOptions) => Promise<ScoreLibrary>,
  { maxUses = 20 }: { maxUses?: number } = {},
) {
  const entries = new Map<string, { library: Promise<ScoreLibrary>; uses: number }>();
  const retire = (key: string) => {
    const entry = entries.get(key);
    entries.delete(key);
    return entry?.library.then((library) => library.dispose(), () => undefined);
  };
  return {
    async get(options: PoolOptions): Promise<ScoreLibrary> {
      const key = JSON.stringify(options);
      if ((entries.get(key)?.uses ?? 0) >= maxUses) {await retire(key);}
      let entry = entries.get(key);
      if (!entry) {
        entry = { library: create(options), uses: 0 };
        entries.set(key, entry);
      }
      entry.uses++;
      try {
        return await entry.library;
      } catch (error) {
        entries.delete(key);
        throw error;
      }
    },
    /** Drop a library that failed, so the next score starts a fresh one. */
    async discard(library: ScoreLibrary): Promise<void> {
      for (const [key, entry] of entries) {
        if (await entry.library.catch(() => null) === library) {await retire(key);}
      }
    },
    async dispose(): Promise<void> {
      await Promise.all([...entries.keys()].map(retire));
    },
  };
}
export type LibraryPool = ReturnType<typeof libraryPool>;
