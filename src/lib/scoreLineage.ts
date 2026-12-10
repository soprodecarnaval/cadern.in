import type { ScoreData } from "../../types/docs";

type LineageScore = Pick<ScoreData, "firstPublished" | "forkedFrom">;

export async function loadScoreLineage(
  scoreId: string,
  getScore: (id: string) => Promise<LineageScore | null>,
  getSongbook: (id: string) => Promise<{ title: string } | null>,
): Promise<string[]> {
  const titles: string[] = [];
  const visited = new Set<string>();
  let id: string | undefined = scoreId;
  while (id && !visited.has(id)) {
    visited.add(id);
    const score = await getScore(id);
    if (!score) { break; }
    titles.push(await firstPublishedLabel(score, getSongbook));
    id = score.forkedFrom?.scoreId;
  }
  return titles.reverse();
}

async function firstPublishedLabel(
  score: LineageScore,
  getSongbook: (id: string) => Promise<{ title: string } | null>,
): Promise<string> {
  const first = score.firstPublished;
  if (!first) {
    return "Ainda não publicada";
  }
  // First published by its owner directly, outside any songbook.
  if (!first.songbookId) {
    return "Publicada avulsa";
  }
  const book = await getSongbook(first.songbookId);
  return book?.title ?? "Caderninho indisponível";
}

export function compactScoreLineage(titles: string[]): string[] {
  return titles.length > 3
    ? [titles[0], "(…)", ...titles.slice(-2)]
    : titles;
}
