import { useEffect, useMemo, useState, ReactNode } from "react";
import {
  getAllProjects,
  getAllScores,
  getLatestScoreRevisions,
  getPublishedScores,
  getScoreParents,
  getScoreRevision,
} from "./lib/db";
import { legacyIsOwner } from "./lib/roles";
import { fetchPublishedCatalog } from "./lib/publishedCatalog";
import { buildPublishedCollection, type LoadedCollection } from "./lib/publishedCollection";
import { createCollectionSearch } from "./lib/collectionSearch";
import { loadOnce } from "./lib/loadOnce";
import { trackCatalogLoad } from "./lib/analytics/catalogLoads";
import { getCaderninUid } from "./lib/siteIdentity";
import { toScoreViewModel } from "./lib/viewModels";
import type { ScoreViewModel } from "../types/viewModels";
import { FEATURE_FLAG_COLLAB_FLOW } from "./featureFlags";
import {
  CollectionContext,
  type CollectionStatus,
} from "./useCollectionContext";

async function loadPublishedCollection(): Promise<LoadedCollection> {
  try {
    const collection = await fetchPublishedCatalog();
    trackCatalogLoad("storage");
    return collection;
  } catch (err) {
    console.error("Published catalog unavailable; reading Firestore", err);
  }
  try {
    const [projects, published] = await Promise.all([getAllProjects(), getPublishedScores()]);
    const collection = await buildPublishedCollection(projects, published, getScoreRevision, getScoreParents);
    trackCatalogLoad("firestore");
    return collection;
  } catch (err) {
    trackCatalogLoad("unavailable");
    throw err;
  }
}

async function loadCollection(): Promise<LoadedCollection> {
  if (FEATURE_FLAG_COLLAB_FLOW) {
    return loadPublishedCollection();
  }
  const [projectDocs, songDocs, revisionDocs, caderninUid] = await Promise.all([
    getAllProjects(),
    getAllScores(),
    getLatestScoreRevisions(),
    getCaderninUid().catch(() => null), // Legacy display titles only.
  ]);

  const filteredProjectDocs = projectDocs.filter(
    (p) => caderninUid && legacyIsOwner(p, caderninUid),
  );

  const projectTitles = new Map(
    filteredProjectDocs.map((p) => [p.id, p.title]),
  );

  const revisionsByScoreId = new Map(revisionDocs.map((r) => [r.scoreId, r]));
  // getAllProjects returns live projects only; a deleted project hides its
  // scores (collab-flow §6).
  const liveProjectIds = new Set(projectDocs.map((p) => p.id));

  const scores: ScoreViewModel[] = [];

  for (const song of songDocs) {
    if (song.deletedAt || !liveProjectIds.has(song.projectId)) {
      continue;
    }
    const revision = revisionsByScoreId.get(song.id);
    if (!revision) {
      continue;
    }

    scores.push(
      toScoreViewModel(
        song,
        revision,
        projectTitles.get(song.projectId) ?? song.projectId,
      ),
    );
  }

  return { allScores: scores, searchScores: scores };
}

// The search routes share this load even when the provider is remounted.
const getCollection = loadOnce(loadCollection);

export function CollectionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<CollectionStatus>("loading");
  const [allScores, setAllScores] = useState<ScoreViewModel[]>([]);
  const [searchScores, setSearchScores] = useState<ScoreViewModel[]>([]);
  const { search, getMatches } = useMemo(() => createCollectionSearch(searchScores), [searchScores]);

  useEffect(() => {
    let active = true;
    void getCollection()
      .then((collection) => {
        if (!active) { return; }
        setAllScores(collection.allScores);
        setSearchScores(collection.searchScores);
        setStatus("ready");
      })
      .catch((err) => {
        if (!active) { return; }
        console.error("loadCollection failed", err);
        setStatus("error");
      });
    return () => { active = false; };
  }, []);

  return (
    <CollectionContext.Provider value={{ status, allScores, search, getMatches }}>
      {children}
    </CollectionContext.Provider>
  );
}
