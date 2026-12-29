import { describe, expect, it, vi } from "vitest";
import { loadOnce } from "./loadOnce";

describe("loadOnce", () => {
  it("does not load until needed, then shares pending and finished results", async () => {
    const load = vi.fn().mockResolvedValue("catalog");
    const get = loadOnce(load);
    expect(load).not.toHaveBeenCalled();
    const first = get();
    expect(get()).toBe(first);
    await expect(first).resolves.toBe("catalog");
    expect(get()).toBe(first);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("retries a failed load on the next call", async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce("catalog");
    const get = loadOnce(load);
    await expect(get()).rejects.toThrow("offline");
    await expect(get()).resolves.toBe("catalog");
    expect(load).toHaveBeenCalledTimes(2);
  });
});
