import { describe, expect, it, vi } from "vitest";
import type { ScoreLibrary } from "../browserScore/types";
import { libraryPool, type PoolOptions } from "./libraryPool";

const options = (width = 100): PoolOptions =>
  ({ partPageStyle: "fitted", textFonts: "shared", fitArea: { widthMm: width, heightMm: 80 }, partPlayback: true }) as unknown as PoolOptions;

function factory() {
  const made: ScoreLibrary[] = [];
  const disposed = new Map<ScoreLibrary, number>();
  const create = vi.fn(() => {
    const library = { dispose: () => { disposed.set(library, (disposed.get(library) ?? 0) + 1); return Promise.resolve(); } } as unknown as ScoreLibrary;
    made.push(library);
    return Promise.resolve(library);
  });
  return { create, made, disposals: (library: ScoreLibrary) => disposed.get(library) ?? 0 };
}

describe("libraryPool", () => {
  it("hands a released library to the next score with the same options", async () => {
    const { create, made, disposals } = factory();
    const pool = libraryPool(create, { capacity: 2 });
    const first = await pool.get(options());
    await pool.release(first);
    expect(await pool.get(options())).toBe(first);
    expect(create).toHaveBeenCalledOnce();
    await pool.dispose();
    expect(made.map(disposals)).toEqual([1]);
  });

  it("gives scores prepared at once their own libraries", async () => {
    const { create } = factory();
    const pool = libraryPool(create, { capacity: 2 });
    const [first, second] = await Promise.all([pool.get(options()), pool.get(options())]);
    expect(first).not.toBe(second);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("keeps at most `capacity` libraries, retiring an idle one for new options", async () => {
    const { create, made, disposals } = factory();
    const pool = libraryPool(create, { capacity: 2 });
    const [first, second] = await Promise.all([pool.get(options()), pool.get(options())]);
    await pool.release(first);
    const wider = await pool.get(options(120));
    expect(wider).not.toBe(first);
    expect(disposals(first)).toBe(1);
    expect(disposals(second)).toBe(0);
    expect(made).toHaveLength(3);
  });

  it("starts a fresh library after a failure or after its uses run out", async () => {
    const { create, made, disposals } = factory();
    const pool = libraryPool(create, { maxUses: 2 });
    const first = await pool.get(options());
    await pool.discard(first);
    expect(disposals(first)).toBe(1);
    const second = await pool.get(options());
    expect(second).not.toBe(first);
    await pool.release(second);
    await pool.release(await pool.get(options()));
    const third = await pool.get(options());
    expect(third).not.toBe(second);
    expect(disposals(second)).toBe(1);
    expect(made).toHaveLength(3);
  });

  it("does not keep a library that failed to start", async () => {
    const create = vi.fn<(options: PoolOptions) => Promise<ScoreLibrary>>()
      .mockRejectedValueOnce(new Error("worker"))
      .mockResolvedValueOnce({ dispose: () => Promise.resolve() } as unknown as ScoreLibrary);
    const pool = libraryPool(create);
    await expect(pool.get(options())).rejects.toThrow("worker");
    await expect(pool.get(options())).resolves.toBeDefined();
  });
});
