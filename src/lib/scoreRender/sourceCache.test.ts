import { describe, expect, it, vi } from "vitest";
import { sourceCache } from "./sourceCache";

const revision = (url: string) => ({ mscz: { url } });

describe("sourceCache", () => {
  it("downloads each revision once, even for calls made at the same time", async () => {
    const download = vi.fn((rev: { mscz: { url: string } }) => Promise.resolve(`bytes of ${rev.mscz.url}`));
    const cache = sourceCache(download);
    const [a, b] = await Promise.all([cache.load(revision("a")), cache.load(revision("a"))]);
    expect(await cache.load(revision("a"))).toBe("bytes of a");
    expect(await cache.load(revision("b"))).toBe("bytes of b");
    expect([a, b]).toEqual(["bytes of a", "bytes of a"]);
    expect(download).toHaveBeenCalledTimes(2);
  });

  it("forgets a failed download so the next load tries again", async () => {
    const download = vi.fn()
      .mockRejectedValueOnce(new Error("rede"))
      .mockResolvedValueOnce("bytes");
    const cache = sourceCache<{ mscz: { url: string } }, string>(download);
    await expect(cache.load(revision("a"))).rejects.toThrow("rede");
    expect(await cache.load(revision("a"))).toBe("bytes");
    expect(download).toHaveBeenCalledTimes(2);
  });

  it("downloads again after a revision is dropped", async () => {
    const download = vi.fn(() => Promise.resolve("bytes"));
    const cache = sourceCache(download);
    await cache.load(revision("a"));
    cache.drop(revision("a"));
    await cache.load(revision("a"));
    expect(download).toHaveBeenCalledTimes(2);
  });
});
