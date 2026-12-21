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
  it("shares one library per option set across scores", async () => {
    const { create, made, disposals } = factory();
    const pool = libraryPool(create);
    expect(await pool.get(options())).toBe(await pool.get(options()));
    expect(await pool.get(options(120))).not.toBe(made[0]);
    expect(create).toHaveBeenCalledTimes(2);
    await pool.dispose();
    expect(made.map(disposals)).toEqual([1, 1]);
  });

  it("starts a fresh library after a failure or after its uses run out", async () => {
    const { create, made, disposals } = factory();
    const pool = libraryPool(create, { maxUses: 2 });
    const first = await pool.get(options());
    await pool.discard(first);
    expect(disposals(first)).toBe(1);
    const second = await pool.get(options());
    expect(second).not.toBe(first);
    await pool.get(options());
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
