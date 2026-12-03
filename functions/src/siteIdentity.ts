// SDK-free contract shared by Functions, the web app, and admin scripts.
export const SITE_IDENTITY_PATH = "_meta/site";

/**
 * Reads a UID usable as an Auth UID and as a member document ID.
 * @param {unknown} value Raw UID.
 * @return {string | null} Valid UID, or null.
 */
export function parseCaderninUid(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 && value.length <= 128 &&
    !/[/\s]/.test(value) &&
    value !== "." && value !== ".." && !/^__.*__$/.test(value) ? value : null;
}
