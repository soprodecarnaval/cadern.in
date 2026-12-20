import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { gzipText } from "./storageEncoding";

const page = `<svg xmlns="http://www.w3.org/2000/svg">${"<rect width='1' height='1'/>".repeat(200)}</svg>`;

describe("gzipText", () => {
  it.each(["image/svg+xml", "application/vnd.recordare.musicxml+xml", "application/json"])(
    "compresses %s so it decompresses to the same bytes", async (type) => {
      const body = await gzipText(new File([page], "page", { type }));
      expect(body.contentEncoding).toBe("gzip");
      expect(body.bytes.byteLength).toBeLessThan(page.length);
      expect(gunzipSync(body.bytes).toString()).toBe(page);
    },
  );

  it("sends binary files as they are", async () => {
    for (const type of ["application/octet-stream", "audio/midi", ""]) {
      const body = await gzipText(new File([page], "score", { type }));
      expect(body.contentEncoding).toBeUndefined();
      expect(new TextDecoder().decode(body.bytes)).toBe(page);
    }
  });

  it("keeps text that doesn't shrink", async () => {
    const body = await gzipText(new File(["{}"], "tiny.json", { type: "application/json" }));
    expect(body).toEqual({ bytes: new TextEncoder().encode("{}").buffer });
  });
});
