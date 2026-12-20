import { describe, expect, it } from "vitest";
import { eachWithLimit, pipeline } from "./concurrency";

const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

describe("eachWithLimit", () => {
  it("runs at most the limit at once and every item once", async () => {
    let running = 0;
    let peak = 0;
    const done: number[] = [];
    await eachWithLimit([1, 2, 3, 4, 5, 6, 7], 3, async (item) => {
      running++;
      peak = Math.max(peak, running);
      await tick(item % 3);
      running--;
      done.push(item);
    });
    expect(peak).toBe(3);
    expect(done.sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("stops starting new items after a failure and throws it", async () => {
    const started: number[] = [];
    await expect(eachWithLimit([1, 2, 3, 4], 1, (item) => {
      started.push(item);
      return item === 2 ? Promise.reject(new Error("upload")) : Promise.resolve();
    })).rejects.toThrow("upload");
    expect(started).toEqual([1, 2]);
  });
});

describe("pipeline", () => {
  it("prepares one at a time in order while up to inFlight stores overlap", async () => {
    const events: string[] = [];
    let preparing = 0;
    let storing = 0;
    let peakStoring = 0;
    await pipeline([1, 2, 3, 4, 5, 6], {
      inFlight: 2,
      prepare: async (item, index) => {
        expect(++preparing).toBe(1);
        events.push(`prepare ${item}@${index}`);
        await tick();
        preparing--;
        return item * 10;
      },
      store: async (prepared, item) => {
        expect(prepared).toBe(item * 10);
        peakStoring = Math.max(peakStoring, ++storing);
        await tick(5);
        storing--;
        events.push(`store ${item}`);
      },
    });
    expect(peakStoring).toBe(2);
    expect(events.filter((event) => event.startsWith("prepare"))).toEqual(
      [1, 2, 3, 4, 5, 6].map((item, index) => `prepare ${item}@${index}`),
    );
    expect(events.filter((event) => event.startsWith("store")).sort()).toEqual([1, 2, 3, 4, 5, 6].map((item) => `store ${item}`));
  });

  it("prepares the next item while the previous one is still storing", async () => {
    const stored = deferred();
    const prepared: number[] = [];
    const run = pipeline([1, 2], {
      inFlight: 1,
      prepare: (item) => { prepared.push(item); return Promise.resolve(item); },
      store: (item) => item === 1 ? stored.promise : Promise.resolve(),
    });
    await tick();
    expect(prepared).toEqual([1, 2]);
    stored.resolve();
    await run;
  });

  it("waits for a free slot before storing and reports the wait", async () => {
    const first = deferred();
    const started: number[] = [];
    let waits = 0;
    const run = pipeline([1, 2, 3], {
      inFlight: 1,
      prepare: (item) => Promise.resolve(item),
      store: (item) => { started.push(item); return item === 1 ? first.promise : Promise.resolve(); },
      wait: async (blocked) => { waits++; await blocked(); },
    });
    await tick();
    expect(started).toEqual([1]);
    first.resolve();
    await run;
    expect(started).toEqual([1, 2, 3]);
    expect(waits).toBeGreaterThanOrEqual(1);
  });

  it("starts nothing after a store fails, lets running stores finish, and throws the first error", async () => {
    const slow = deferred();
    const prepared: number[] = [];
    const finished: number[] = [];
    const run = pipeline([1, 2, 3, 4], {
      inFlight: 2,
      prepare: async (item) => { prepared.push(item); await tick(); return item; },
      store: async (item) => {
        if (item === 1) {await slow.promise; finished.push(item); return;}
        throw new Error(`envio ${item}`);
      },
    });
    await tick(10);
    slow.resolve();
    await expect(run).rejects.toThrow("envio 2");
    expect(prepared).toEqual([1, 2, 3]);
    expect(finished).toEqual([1]);
  });

  it("stops at a failed prepare after the running stores finish", async () => {
    const slow = deferred();
    const finished: number[] = [];
    const run = pipeline([1, 2, 3], {
      inFlight: 2,
      prepare: (item) => item === 2 ? Promise.reject(new Error("render")) : Promise.resolve(item),
      store: async (item) => { await slow.promise; finished.push(item); },
    });
    await tick();
    slow.resolve();
    await expect(run).rejects.toThrow("render");
    expect(finished).toEqual([1]);
  });

  it("stops when aborted", async () => {
    const controller = new AbortController();
    const prepared: number[] = [];
    await expect(pipeline([1, 2, 3], {
      inFlight: 2,
      signal: controller.signal,
      prepare: (item) => { prepared.push(item); if (item === 1) {controller.abort();} return Promise.resolve(item); },
      store: () => Promise.resolve(),
    })).rejects.toThrow();
    expect(prepared).toEqual([1]);
  });

  it("prepares up to `preparing` items at once, started in order, and stores each once", async () => {
    const gates = [deferred(), deferred(), deferred()];
    let active = 0, peak = 0;
    const started: number[] = [];
    const stored: number[] = [];
    const run = pipeline([0, 1, 2], {
      preparing: 2,
      inFlight: 2,
      prepare: async (item) => {
        started.push(item);
        peak = Math.max(peak, ++active);
        await gates[item].promise;
        active--;
        return item;
      },
      store: (item) => { stored.push(item); return Promise.resolve(); },
    });
    await tick();
    expect(started).toEqual([0, 1]);
    gates[1].resolve();
    await tick();
    expect(started).toEqual([0, 1, 2]);
    gates[0].resolve();
    gates[2].resolve();
    await run;
    expect(peak).toBe(2);
    expect(stored.sort()).toEqual([0, 1, 2]);
  });

  it("lets the other prepare finish but stores nothing new after a prepare fails", async () => {
    const other = deferred();
    const stored: number[] = [];
    const run = pipeline([0, 1, 2], {
      preparing: 2,
      inFlight: 2,
      prepare: async (item) => {
        if (item === 0) {throw new Error("render");}
        await other.promise;
        return item;
      },
      store: (item) => { stored.push(item); return Promise.resolve(); },
    });
    await tick();
    other.resolve();
    await expect(run).rejects.toThrow("render");
    expect(stored).toEqual([]);
  });
});
