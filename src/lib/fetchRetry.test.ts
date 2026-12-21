import { describe, expect, it, vi } from "vitest";
import { fetchWithRetry } from "./fetchRetry";

const truncated = () => new TypeError("Content-Length header of network response exceeds response Body.");
const text = (response: Response) => response.text();

describe("fetchWithRetry", () => {
  it("downloads again after a truncated body or a server error", async () => {
    const body = { text: () => Promise.reject(truncated()) } as unknown as Response;
    const fetchFile = vi.fn()
      .mockResolvedValueOnce(body)
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(new Response("ok"));
    await expect(fetchWithRetry("/file", text, { fetchFile, delayMs: 0 })).resolves.toBe("ok");
    expect(fetchFile).toHaveBeenCalledTimes(3);
  });

  it("gives up with the last error", async () => {
    const fetchFile = vi.fn(() => Promise.reject(truncated()));
    await expect(fetchWithRetry("/file", text, { fetchFile, delayMs: 0 })).rejects.toThrow("Content-Length");
    expect(fetchFile).toHaveBeenCalledTimes(3);
  });

  it("hands the last server error to the reader and stops when cancelled", async () => {
    const fetchFile = vi.fn(() => Promise.resolve(new Response(null, { status: 500 })));
    await expect(fetchWithRetry("/file", (response) => Promise.resolve(response.status), { fetchFile, delayMs: 0 }))
      .resolves.toBe(500);
    const controller = new AbortController();
    const cancelling = vi.fn(() => { controller.abort(); return Promise.reject(truncated()); });
    await expect(fetchWithRetry("/file", text, { fetchFile: cancelling, signal: controller.signal })).rejects.toThrow();
    expect(cancelling).toHaveBeenCalledTimes(1);
  });
});
