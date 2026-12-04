import { safeFilename } from "./partFiles";

/** `<project> - <title> - versão <n>.<extension>`, safe on every file system. */
export const scoreDownloadName = (
  score: { projectTitle: string; title: string; revisionNumber: number },
  extension: string,
): string =>
  `${safeFilename(
    [score.projectTitle, score.title, `versão ${score.revisionNumber}`]
      .map((segment) => segment.trim())
      .filter(Boolean)
      .join(" - "),
  )}.${extension}`;

/**
 * Saves `url` as `filename`. Storage URLs are cross-origin, where browsers
 * ignore the `download` attribute, so the file is fetched into a blob first.
 * Falls back to navigating to the URL when the fetch fails.
 */
export const downloadAs = async (
  url: string,
  filename: string,
  fetcher: typeof fetch = fetch,
): Promise<void> => {
  let blobUrl: string;
  try {
    const response = await fetcher(url);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    blobUrl = URL.createObjectURL(await response.blob());
  } catch {
    window.location.assign(url);
    return;
  }
  const anchor = document.createElement("a");
  anchor.href = blobUrl;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 0);
};
