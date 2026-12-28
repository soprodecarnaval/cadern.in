import type { ProjectDoc, ScoreDoc, ScoreRevisionDoc } from "../../types/docs";
import type { ScoreViewModel } from "../../types/viewModels";
import { catalogParents, type ReadScoreParents } from "../../functions/src/catalogLineage";
import type { WithId } from "./db";
import { groupScoreVersions, type LineageScore } from "./scorePicker";
import { toScoreViewModel } from "./viewModels";

export interface LoadedCollection {
  allScores: ScoreViewModel[];
  searchScores: ScoreViewModel[];
}

export function catalogLineage(parents: Record<string, string>): LineageScore[] {
  return Object.entries(parents).map(([id, scoreId]) => ({ id, forkedFrom: { scoreId } }));
}

export async function buildPublishedCollection(
  projects: WithId<ProjectDoc>[],
  known: WithId<ScoreDoc>[],
  getRevision: (scoreId: string, revisionId: string) => Promise<WithId<ScoreRevisionDoc> | null>,
  readParents?: ReadScoreParents,
): Promise<LoadedCollection> {
  const titles = new Map(projects.filter((p) => !p.deletedAt).map((p) => [p.id, p.title]));
  const candidates = known.filter((s) => !s.deletedAt && s.published && titles.has(s.projectId));
  const loaded = await Promise.all(candidates.map(async (doc) => {
    const revision = await getRevision(doc.id, doc.published!.revisionId);
    return revision ? { doc, score: toScoreViewModel(doc, revision, titles.get(doc.projectId)!) } : null;
  }));
  const available = loaded.filter((s): s is NonNullable<typeof s> => s !== null);
  const parents = await catalogParents(
    available.map(({ doc }) => doc.id),
    new Map(known.map(({ id, forkedFrom }) => [id, forkedFrom?.scoreId])),
    readParents,
  );
  return collectionOf(available, catalogLineage(parents));
}

/** Search shows one version per project; every published one stays restorable. */
export function collectionOf(
  available: { doc: LineageScore & Pick<ScoreDoc, "projectId" | "createdAt">; score: ScoreViewModel }[],
  lineage: LineageScore[],
): LoadedCollection {
  return {
    allScores: available.map((s) => s.score),
    searchScores: groupScoreVersions(available, lineage).map((group) => group[0].score),
  };
}
