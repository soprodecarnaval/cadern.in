/** Run `task` over `items`, at most `limit` at a time; the first failure stops new starts and is thrown. */
export async function eachWithLimit<T>(items: readonly T[], limit: number, task: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  let failed = false;
  const worker = async () => {
    while (!failed && next < items.length) {
      const item = items[next++];
      try {
        await task(item);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

export type PipelineStages<T, P> = {
  /** One item at a time, in order. */
  prepare: (item: T, index: number) => Promise<P>;
  /** Up to `inFlight` items at a time, each after its `prepare`. */
  store: (prepared: P, item: T, index: number) => Promise<void>;
  inFlight: number;
  signal?: AbortSignal;
  /** Wraps the time `prepare` spends blocked on a full `store` stage. */
  wait?: (run: () => Promise<void>) => Promise<void>;
};

/**
 * Two-stage pipeline: the next `prepare` overlaps the running `store` calls, and waits while
 * `inFlight` of them run, so at most that many prepared items are held. After the first failure
 * nothing new starts; stores already running finish before that failure is thrown.
 */
export async function pipeline<T, P>(
  items: readonly T[],
  { prepare, store, inFlight, signal, wait = (run) => run() }: PipelineStages<T, P>,
): Promise<void> {
  const running = new Set<Promise<void>>();
  let failure: { error: unknown } | undefined;
  const fail = (error: unknown) => { failure ??= { error }; };
  try {
    for (const [index, item] of items.entries()) {
      if (failure) {break;}
      signal?.throwIfAborted();
      const prepared = await prepare(item, index);
      if (running.size >= inFlight && !failure) {
        await wait(async () => {
          while (running.size >= inFlight && !failure) {await Promise.race(running);}
        });
      }
      if (failure) {break;}
      signal?.throwIfAborted();
      const task: Promise<void> = store(prepared, item, index).then(() => undefined, fail).finally(() => running.delete(task));
      running.add(task);
    }
  } catch (error) {
    fail(error);
  }
  await Promise.all(running);
  if (failure) {throw failure.error;}
}
