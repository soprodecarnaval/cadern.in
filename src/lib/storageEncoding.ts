/** Text files worth compressing: pages, MusicXML, the sidecar and playback timings. */
const TEXT_TYPES = new Set(["image/svg+xml", "application/vnd.recordare.musicxml+xml", "application/json"]);

export type UploadBody = { bytes: ArrayBuffer | Uint8Array; contentEncoding?: "gzip" };

/**
 * Gzip a text file for Storage, which serves it with `Content-Encoding: gzip`: browsers decompress
 * it themselves and other clients get it decompressed by the server. Other files, and text that
 * doesn't shrink, are sent as they are.
 */
export async function gzipText(file: Blob): Promise<UploadBody> {
  const bytes = await file.arrayBuffer();
  if (!TEXT_TYPES.has(file.type)) {return { bytes };}
  const compressed = new Uint8Array(await new Response(
    new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip")),
  ).arrayBuffer());
  return compressed.byteLength < bytes.byteLength ? { bytes: compressed, contentEncoding: "gzip" } : { bytes };
}
