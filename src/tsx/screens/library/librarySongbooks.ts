import type { ProjectDoc, SongbookDoc } from "../../../../types/docs";
import type { WithId } from "../../../lib/db";
import type { LibrarySongbook } from "./LibraryPageView";

export function librarySongbookItems(
  published: WithId<SongbookDoc>[],
  liveProjects: Pick<WithId<ProjectDoc>, "id" | "title">[],
): LibrarySongbook[] {
  const titles = new Map(liveProjects.map((project) => [project.id, project.title]));
  // Project soft deletes leave the songbook's publication intact.
  return published.flatMap((songbook) => {
    const projectTitle = titles.get(songbook.projectId);
    return projectTitle === undefined ? [] : [{ ...songbook, projectTitle }];
  });
}
