import type { ScoreLibrary } from "../browserScore/types";
import type { libraryOptionsFor } from "./profile";

export type PoolOptions = ReturnType<typeof libraryOptionsFor> & { partPlayback: boolean };

type Entry = { key: string; library: Promise<ScoreLibrary>; uses: number; busy: boolean };

/**
 * Score libraries (one engine worker each) shared by the scores of one job. A score checks one out
 * with `get` and gives it back with `release`, so scores prepared at once each get their own. Idle
 * libraries are kept for later scores with the same options; at most `capacity` are kept, the
 * oldest idle one making way for a new option set. A library is replaced after `maxUses` scores, or
 * at once after a failure (`discard`), so a worker's memory or a broken state can't carry far.
 */
export function libraryPool(
  create: (options: PoolOptions) => Promise<ScoreLibrary>,
  { maxUses = 20, capacity = 1 }: { maxUses?: number; capacity?: number } = {},
) {
  const entries: Entry[] = [];
  const retire = (entry: Entry) => {
    entries.splice(entries.indexOf(entry), 1);
    return entry.library.then((library) => library.dispose(), () => undefined);
  };
  const entryOf = async (library: ScoreLibrary) => {
    for (const entry of entries) {
      if (await entry.library.catch(() => null) === library) {return entry;}
    }
    return undefined;
  };
  return {
    async get(options: PoolOptions): Promise<ScoreLibrary> {
      const key = JSON.stringify(options);
      for (const worn of entries.filter((entry) => !entry.busy && entry.key === key && entry.uses >= maxUses)) {await retire(worn);}
      let entry = entries.find((candidate) => !candidate.busy && candidate.key === key);
      if (!entry) {
        const idle = entries.find((candidate) => !candidate.busy);
        if (idle && entries.length >= capacity) {await retire(idle);}
        entry = { key, library: create(options), uses: 0, busy: false };
        entries.push(entry);
      }
      entry.busy = true;
      entry.uses++;
      try {
        return await entry.library;
      } catch (error) {
        if (entries.includes(entry)) {entries.splice(entries.indexOf(entry), 1);}
        throw error;
      }
    },
    /** Give a library back for later scores. */
    async release(library: ScoreLibrary): Promise<void> {
      const entry = await entryOf(library);
      if (entry) {entry.busy = false;}
    },
    /** Drop a library that failed, so the next score starts a fresh one. */
    async discard(library: ScoreLibrary): Promise<void> {
      const entry = await entryOf(library);
      if (entry) {await retire(entry);}
    },
    async dispose(): Promise<void> {
      await Promise.all([...entries].map(retire));
    },
  };
}
export type LibraryPool = ReturnType<typeof libraryPool>;
