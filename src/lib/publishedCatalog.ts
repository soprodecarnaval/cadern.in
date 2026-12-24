import { Timestamp } from "firebase/firestore";
import { z } from "zod";
import { CATALOG_PATH, CATALOG_VERSION } from "../../functions/src/catalogFormat";
import { zScoreDoc, zScoreRevisionDoc } from "../../types/docs";
import { storage } from "../firebase";
import { collectionOf, type LoadedCollection } from "./publishedCollection";
import { toScoreViewModel } from "./viewModels";

const zTime = z.number().transform((ms) => Timestamp.fromMillis(ms));

const zCatalog = z.object({
  version: z.literal(CATALOG_VERSION),
  projects: z.array(z.object({ id: z.string(), title: z.string() })),
  scores: z.array(
    zScoreDoc
      .pick({ title: true, composer: true, sub: true, tags: true, cachedMetadata: true, metadataOverride: true })
      .extend({
        id: z.string(),
        projectId: z.string(),
        createdAt: zTime,
        revision: zScoreRevisionDoc.extend({ id: z.string(), uploadedAt: zTime }),
      }),
  ),
  parents: z.record(z.string()),
});

/** The collection held by a catalog file. Throws when it isn't a valid one. */
export function parsePublishedCatalog(json: unknown): LoadedCollection {
  const { projects, scores, parents } = zCatalog.parse(json);
  const titles = new Map(projects.map((project) => [project.id, project.title]));
  const lineage = Object.entries(parents).map(([id, scoreId]) => ({ id, forkedFrom: { scoreId } }));
  const forks = new Map(lineage.map((score) => [score.id, score]));
  return collectionOf(
    scores.map(({ revision, ...score }) => ({
      doc: { ...score, ...forks.get(score.id) },
      score: toScoreViewModel(score, revision, titles.get(score.projectId) ?? score.projectId),
    })),
    lineage,
  );
}

// The file is public, so its address needs no download token and no request
// to find it.
function catalogUrl(): string {
  const host = import.meta.env.VITE_USE_EMULATORS === "true"
    ? "http://127.0.0.1:9199" : "https://firebasestorage.googleapis.com";
  const bucket = storage.app.options.storageBucket ?? "";
  return `${host}/v0/b/${bucket}/o/${encodeURIComponent(CATALOG_PATH)}?alt=media`;
}

export async function fetchPublishedCatalog(): Promise<LoadedCollection> {
  const response = await fetch(catalogUrl());
  if (!response.ok) {
    throw new Error(`Published catalog: HTTP ${response.status}`);
  }
  return parsePublishedCatalog(await response.json());
}
