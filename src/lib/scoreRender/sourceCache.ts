type Revision = { mscz: { url: string } };

export type SourceCache<R extends Revision, V> = {
  /** The first call for a revision starts its download; later calls share it. */
  load: (revision: R) => Promise<V>;
  drop: (revision: R) => void;
};

/** One download per revision for a job's lifetime; a failed download is forgotten so it can be retried. */
export function sourceCache<R extends Revision, V>(download: (revision: R) => Promise<V>): SourceCache<R, V> {
  const entries = new Map<string, Promise<V>>();
  return {
    load(revision) {
      const key = revision.mscz.url;
      const cached = entries.get(key);
      if (cached) {return cached;}
      const entry = download(revision);
      entries.set(key, entry);
      // Also keeps a prefetch nobody awaited yet from reporting an unhandled rejection.
      entry.catch(() => {
        if (entries.get(key) === entry) {entries.delete(key);}
      });
      return entry;
    },
    drop(revision) {
      entries.delete(revision.mscz.url);
    },
  };
}
