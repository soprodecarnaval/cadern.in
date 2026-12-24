// SDK-free contract shared by the function that writes the published catalog
// and the web app that reads it (task 037).

// A new format takes a new path, so tabs opened before a deploy keep theirs.
export const CATALOG_VERSION = 1;
export const CATALOG_PATH = `catalog/v${CATALOG_VERSION}.json`;

/** Fields copied as stored: what the web app needs to name a score. */
export const CATALOG_SCORE_FIELDS = [
  "title", "composer", "sub", "tags", "cachedMetadata", "metadataOverride",
] as const;

/** Fields copied as stored: what the web app shows, plays and prints. */
export const CATALOG_REVISION_FIELDS = [
  "revisionNumber", "uploadedBy", "mscz", "metajson", "midi", "parts",
  "arrangement", "notes", "positionConversion",
] as const;

type Stored<K extends string> = Partial<Record<K, unknown>>;

/** Times are in milliseconds. */
export type CatalogRevision = Stored<typeof CATALOG_REVISION_FIELDS[number]> & {
  id: string;
  uploadedAt: number;
};

export type CatalogScore = Stored<typeof CATALOG_SCORE_FIELDS[number]> & {
  id: string;
  projectId: string;
  createdAt: number;
  /** The published version, not the latest one. */
  revision: CatalogRevision;
};

export interface Catalog {
  version: typeof CATALOG_VERSION;
  /** The instant the database was read. */
  builtAt: number;
  projects: { id: string; title: string }[];
  scores: CatalogScore[];
  /**
   * Fork → source, for the published scores and their ancestors. Unpublished
   * ancestors appear only here, by id: grouping versions needs the links.
   */
  parents: Record<string, string>;
}
